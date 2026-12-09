defmodule Relay.Prekeys do
  @moduledoc """
  Pre-key management context.
  Only PUBLIC keys are handled here — private keys never leave the client device.
  """

  import Ecto.Query
  alias Relay.{Repo, Identity, PrekeyBundle, OneTimePrekey}

  @doc """
  Register a new identity and its pre-key material.
  Upserts the identity and replaces the signed prekey bundle.
  """
  def register(params) do
    fingerprint = derive_fingerprint(params.identity_key_dh)
    ed_pub = params.identity_key_ed

    with :ok <- verify_prekey_signatures(ed_pub, params.signed_prekey, params.kyber_prekey) do
      Repo.transaction(fn ->
        identity =
          case Repo.get_by(Identity, fingerprint: fingerprint) do
            nil ->
              %Identity{}
              |> Identity.changeset(%{
                fingerprint: fingerprint,
                identity_key_b64: Base.encode64(ed_pub),
                registration_id: params.registration_id,
                device_id: params.device_id || 1,
              })
              |> Repo.insert!()

            existing ->
              # Prevent MITM takeover: once a fingerprint is bound to an Ed25519 identity key,
              # re-registration with a different Ed25519 key must be rejected.
              if existing.identity_key_b64 != Base.encode64(ed_pub) do
                Repo.rollback(:identity_key_mismatch)
              end
              existing
          end

        # Replace signed prekey bundle
        Repo.delete_all(from b in PrekeyBundle, where: b.identity_id == ^identity.id)

        %PrekeyBundle{}
        |> PrekeyBundle.changeset(%{
          identity_id: identity.id,
          identity_key: params.identity_key_dh,
          signed_prekey_id: params.signed_prekey.key_id,
          signed_prekey: params.signed_prekey.public_key,
          signed_prekey_sig: params.signed_prekey.signature,
          kyber_prekey_id: params.kyber_prekey[:key_id] || 0,
          kyber_prekey: params.kyber_prekey[:public_key] || <<>>,
          kyber_prekey_sig: params.kyber_prekey[:signature] || <<>>,
        })
        |> Repo.insert!()

        # Insert one-time pre-keys (de-duplicate by key_id)
        Enum.each(params.one_time_prekeys, fn otk ->
          %OneTimePrekey{}
          |> OneTimePrekey.changeset(%{
            identity_id: identity.id,
            key_id: otk.key_id,
            public_key: otk.public_key,
          })
          |> Repo.insert(on_conflict: :nothing)
        end)

        identity
      end)
    end
  end

  defp verify_prekey_signatures(ed_pub, spk, kpk) when byte_size(ed_pub) == 32 do
    spk_ok =
      byte_size(spk.signature) == 64 and
        :crypto.verify(:eddsa, :none, spk.public_key, spk.signature, [ed_pub, :ed25519])

    kpk_ok =
      case kpk do
        %{public_key: <<>>} -> true
        %{public_key: pub, signature: sig} when byte_size(sig) == 64 ->
          :crypto.verify(:eddsa, :none, pub, sig, [ed_pub, :ed25519])
        _ -> false
      end

    if spk_ok and kpk_ok, do: :ok, else: {:error, :invalid_prekey_signature}
  end

  defp verify_prekey_signatures(_, _, _), do: {:error, :invalid_identity_key}

  @doc """
  Fetch the pre-key bundle for a peer, consuming one one-time prekey atomically.
  Includes `otk_remaining` so the client knows when to replenish its OTK pool.
  Returns `{:ok, bundle}` or `{:error, :not_found}`.
  """
  def fetch_bundle(fingerprint) do
    case Repo.get_by(Identity, fingerprint: fingerprint) do
      nil ->
        {:error, :not_found}

      identity ->
        bundle = Repo.get_by!(PrekeyBundle, identity_id: identity.id)
        otk = consume_one_time_prekey(identity.id)
        remaining = Repo.aggregate(
          from(k in OneTimePrekey, where: k.identity_id == ^identity.id),
          :count
        )

        {:ok, %{
          registration_id: identity.registration_id,
          identity_key_dh: bundle.identity_key,
          identity_key_ed: Base.decode64!(identity.identity_key_b64),
          signed_prekey_id: bundle.signed_prekey_id,
          signed_prekey: bundle.signed_prekey,
          signed_prekey_signature: bundle.signed_prekey_sig,
          kyber_prekey_id: bundle.kyber_prekey_id,
          kyber_prekey: bundle.kyber_prekey,
          kyber_prekey_signature: bundle.kyber_prekey_sig,
          one_time_prekey_id: otk && otk.key_id,
          one_time_prekey: otk && otk.public_key,
          otk_remaining: remaining,
        }}
    end
  end

  @doc """
  Add replenished one-time prekeys for an existing identity.
  The identity is looked up by fingerprint derived from `identity_key_dh`.
  Returns `{:ok, count_added}` or `{:error, :not_found}`.
  """
  def replenish(fingerprint, one_time_prekeys) do
    case Repo.get_by(Identity, fingerprint: fingerprint) do
      nil ->
        {:error, :not_found}

      identity ->
        inserted =
          Enum.count(one_time_prekeys, fn otk ->
            result =
              %OneTimePrekey{}
              |> OneTimePrekey.changeset(%{
                identity_id: identity.id,
                key_id: otk.key_id,
                public_key: otk.public_key,
              })
              |> Repo.insert(on_conflict: :nothing)

            match?({:ok, _}, result)
          end)

        {:ok, inserted}
    end
  end

  # Atomically fetch and delete a one-time prekey.
  defp consume_one_time_prekey(identity_id) do
    Repo.transaction(fn ->
      query =
        from k in OneTimePrekey,
          where: k.identity_id == ^identity_id,
          limit: 1,
          lock: "FOR UPDATE SKIP LOCKED"

      case Repo.one(query) do
        nil -> nil
        otk ->
          Repo.delete!(otk)
          otk
      end
    end)
    |> case do
      {:ok, result} -> result
      _ -> nil
    end
  end

  defp derive_fingerprint(identity_key_dh) do
    :crypto.hash(:sha256, identity_key_dh) |> Base.encode16(case: :lower)
  end
end
