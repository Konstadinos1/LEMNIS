import { KeyRound, Plus, ShieldAlert, UserCheck } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { isValidEvmAddress } from '../runtime/erc4337Preview';
import type { WalletState } from '../runtime/walletEngine';

interface SecurityPrivacyViewProps {
  wallet: WalletState;
  aliceFingerprint: string;
  onAddGuardian: (label: string, address: string) => void;
  onToggleGuardian: (id: string) => void;
  onUpdateThreshold: (nextThreshold: number) => void;
  onCreateSessionKey: (label: string, dailyLimitUsd: number) => void;
  onRevokeSessionKey: (id: string) => void;
}

const MIN_SESSION_LIMIT_USD = 25;
const MAX_SESSION_LIMIT_USD = 2500;

const ZERO_JOIN_ROWS = [
  {
    attribute: 'Primary Identifier',
    messaging: 'SHA-256(X25519 Identity Key) · 64-char hex',
    onchain: 'Base ERC-4337 Smart Account 0x address',
    shared: 'None',
  },
  {
    attribute: 'Authentication Primitive',
    messaging: 'Ed25519 challenge-response + short-lived JWT',
    onchain: 'WebAuthn / Secure Enclave P-256 Passkey',
    shared: 'None',
  },
  {
    attribute: 'Server Persistence',
    messaging: 'Elixir Relay + Redis (opaque ciphertext, bounded 500/thread)',
    onchain: 'Fastify Paymaster DB (gas counters per 0x sender)',
    shared: 'Zero FK / Zero Join Key',
  },
  {
    attribute: 'Receipt Sharing',
    messaging: 'Client encrypts SwapReceipt inside Double Ratchet payload',
    onchain: 'Public Base transaction hash verified on-chain',
    shared: 'Client-only opt-in',
  },
] as const;

export function SecurityPrivacyView({
  wallet,
  aliceFingerprint,
  onAddGuardian,
  onToggleGuardian,
  onUpdateThreshold,
  onCreateSessionKey,
  onRevokeSessionKey,
}: SecurityPrivacyViewProps) {
  const [guardianLabel, setGuardianLabel] = useState('');
  const [guardianAddress, setGuardianAddress] = useState('');
  const [guardianErr, setGuardianErr] = useState<string | null>(null);

  const [sessionLabel, setSessionLabel] = useState('');
  const [sessionLimit, setSessionLimit] = useState('150');
  const [sessionErr, setSessionErr] = useState<string | null>(null);

  const activeGuardians = wallet.guardians.filter((g) => g.active);
  const maxThreshold = Math.max(1, activeGuardians.length);

  function handleGuardianSubmit(event: FormEvent) {
    event.preventDefault();
    setGuardianErr(null);
    const label = guardianLabel.trim();
    const addr = guardianAddress.trim();
    if (!label) {
      setGuardianErr('Guardian label is required');
      return;
    }
    if (!isValidEvmAddress(addr)) {
      setGuardianErr('Guardian address must be a valid 0x EVM address');
      return;
    }
    onAddGuardian(label, `${addr.slice(0, 6)}…${addr.slice(-4)}`);
    setGuardianLabel('');
    setGuardianAddress('');
  }

  function handleSessionSubmit(event: FormEvent) {
    event.preventDefault();
    setSessionErr(null);
    const label = sessionLabel.trim();
    const limit = Number.parseFloat(sessionLimit);
    if (!label) {
      setSessionErr('Session key label is required');
      return;
    }
    if (!Number.isFinite(limit) || limit < MIN_SESSION_LIMIT_USD || limit > MAX_SESSION_LIMIT_USD) {
      setSessionErr(`Daily USD cap must be between $${MIN_SESSION_LIMIT_USD} and $${MAX_SESSION_LIMIT_USD}`);
      return;
    }
    onCreateSessionKey(label, limit);
    setSessionLabel('');
  }

  return (
    <main className="page-section">
      <div className="container stack-lg">
        <div>
          <span className="eyebrow" style={{ marginBottom: 4 }}>
            ACCOUNT ABSTRACTION &amp; PRIVACY ISOLATION
          </span>
          <h1 style={{ fontSize: 30 }}>Passkey Recovery, Scoped Session Keys &amp; Zero-Join Boundary</h1>
        </div>

        <div className="grid-2" style={{ alignItems: 'start' }}>
          <section className="sheet sheet-pad stack-md">
            <div className="row-between">
              <div>
                <span className="eyebrow" style={{ marginBottom: 4 }}>
                  SOCIAL RECOVERY MODULE
                </span>
                <h2 style={{ fontSize: 20 }}>Guardians ({activeGuardians.length} active)</h2>
              </div>
              <span className="badge badge-teal tabular">
                <UserCheck size={13} />
                <span>
                  Threshold: {Math.min(wallet.recoveryThreshold, maxThreshold)} of {activeGuardians.length}
                </span>
              </span>
            </div>

            <div className="row-between recessed">
              <span style={{ fontSize: 13.5, fontWeight: 500 }}>Required Guardian Signatures (M-of-N)</span>
              <div className="segmented">
                {Array.from({ length: maxThreshold }, (_, idx) => idx + 1).map((m) => (
                  <button
                    key={m}
                    type="button"
                    className={`segmented-btn ${wallet.recoveryThreshold === m ? 'active' : ''}`}
                    onClick={() => onUpdateThreshold(m)}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="stack-sm">
              {wallet.guardians.map((guardian) => (
                <div key={guardian.id} className="recessed row-between">
                  <div>
                    <div style={{ fontWeight: 600, fontSize: 14 }}>{guardian.label}</div>
                    <div className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                      {guardian.address}
                    </div>
                  </div>
                  <button
                    type="button"
                    className={`btn btn-sm ${guardian.active ? 'btn-danger' : 'btn-secondary'}`}
                    onClick={() => onToggleGuardian(guardian.id)}
                  >
                    {guardian.active ? 'Revoke' : 'Restore'}
                  </button>
                </div>
              ))}
            </div>

            {guardianErr && <div className="callout callout-danger">{guardianErr}</div>}

            <form onSubmit={handleGuardianSubmit} className="stack-sm">
              <div className="grid-2">
                <input
                  type="text"
                  className="input"
                  placeholder="Guardian label (e.g. Notary Vault)"
                  value={guardianLabel}
                  onChange={(e) => setGuardianLabel(e.target.value)}
                  aria-label="Guardian label"
                />
                <input
                  type="text"
                  className="input mono"
                  placeholder="0x… Base address"
                  value={guardianAddress}
                  onChange={(e) => setGuardianAddress(e.target.value)}
                  aria-label="Guardian address"
                />
              </div>
              <button type="submit" className="btn btn-secondary">
                <Plus size={15} />
                <span>Add Recovery Guardian</span>
              </button>
            </form>
          </section>

          <section className="sheet sheet-pad stack-md">
            <div className="row-between">
              <div>
                <span className="eyebrow" style={{ marginBottom: 4 }}>
                  EPHEMERAL DELEGATED SIGNERS
                </span>
                <h2 style={{ fontSize: 20 }}>Scoped Session Keys</h2>
              </div>
              <span className="badge badge-brass">
                <KeyRound size={13} />
                <span>24h TTL · Allowlist Scoped</span>
              </span>
            </div>

            <div className="stack-sm">
              {wallet.sessionKeys.map((key) => (
                <div key={key.id} className="recessed stack-sm">
                  <div className="row-between">
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>{key.label}</div>
                      <div className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                        {key.publicKeyShort} · {key.allowedScope}
                      </div>
                    </div>
                    {key.revoked ? (
                      <span className="badge badge-danger">Revoked</span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => onRevokeSessionKey(key.id)}
                      >
                        Revoke Key
                      </button>
                    )}
                  </div>
                  <div className="row-between mono" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                    <span>
                      Daily Spend: ${key.spentTodayUsd.toFixed(0)} / ${key.dailyLimitUsd.toFixed(0)} USD
                    </span>
                    <span>Status: {key.revoked ? 'Disabled' : 'Active'}</span>
                  </div>
                </div>
              ))}
            </div>

            {sessionErr && <div className="callout callout-danger">{sessionErr}</div>}

            <form onSubmit={handleSessionSubmit} className="stack-sm">
              <div className="grid-2">
                <input
                  type="text"
                  className="input"
                  placeholder="Session key purpose"
                  value={sessionLabel}
                  onChange={(e) => setSessionLabel(e.target.value)}
                  aria-label="Session key label"
                />
                <input
                  type="number"
                  className="input mono"
                  min={MIN_SESSION_LIMIT_USD}
                  max={MAX_SESSION_LIMIT_USD}
                  value={sessionLimit}
                  onChange={(e) => setSessionLimit(e.target.value)}
                  aria-label="Session key daily limit USD"
                />
              </div>
              <button type="submit" className="btn btn-primary">
                <Plus size={15} />
                <span>Mint Scoped P-256 Session Key</span>
              </button>
            </form>
          </section>
        </div>

        <section className="sheet">
          <div className="sheet-pad row-between" style={{ paddingBottom: 14 }}>
            <div>
              <span className="eyebrow" style={{ marginBottom: 4 }}>
                ARCHITECTURAL PRIVACY GUARANTEE
              </span>
              <h2 style={{ fontSize: 21 }}>Zero-Join-Key Separation Matrix</h2>
            </div>
            <span className="badge badge-emerald">
              <ShieldAlert size={13} />
              <span>Active fp: {aliceFingerprint.slice(0, 12)}… ≠ {wallet.smartAccountAddress.slice(0, 10)}…</span>
            </span>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Domain Boundary</th>
                  <th>E2EE Messaging Domain</th>
                  <th>On-Chain Base Domain</th>
                  <th>Server Correlation</th>
                </tr>
              </thead>
              <tbody>
                {ZERO_JOIN_ROWS.map((row) => (
                  <tr key={row.attribute}>
                    <td style={{ fontWeight: 600 }}>{row.attribute}</td>
                    <td>{row.messaging}</td>
                    <td>{row.onchain}</td>
                    <td>
                      <span className="badge badge-teal">{row.shared}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </main>
  );
}
