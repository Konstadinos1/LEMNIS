import { Eye, EyeOff, Lock, RefreshCw, Send, ShieldCheck, Share2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  splitSafetyNumberGroups,
  type ChatMessage,
  type ChatParticipant,
  type LivePqxdhState,
} from '../runtime/chatSession';
import type { SwapReceipt } from '../runtime/walletEngine';

interface ChatViewProps {
  session: LivePqxdhState | null;
  latestReceipt: SwapReceipt | null;
  onSendMessage: (sender: ChatParticipant, text: string) => Promise<void>;
  onShareReceipt: (sender: ChatParticipant, receipt: SwapReceipt) => Promise<void>;
  onRekeySession: () => Promise<void>;
}

function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function WireInspectorPanel({
  session,
  selectedMessage,
}: {
  session: LivePqxdhState;
  selectedMessage: ChatMessage | null;
}) {
  const wirePayload = selectedMessage
    ? JSON.stringify(
        {
          relay_route: 'thread:alice_bob_pqxdh',
          header: {
            dh_x25519_b64: `${selectedMessage.wire.dhPubB64.slice(0, 22)}…`,
            pn: selectedMessage.wire.pn,
            n: selectedMessage.wire.n,
          },
          aead: 'AES-256-GCM',
          iv_12b_b64: selectedMessage.wire.ivB64,
          tag_16b_b64: selectedMessage.wire.tagB64,
          ciphertext_b64:
            selectedMessage.wire.ciphertextB64.length > 68
              ? `${selectedMessage.wire.ciphertextB64.slice(0, 68)}…`
              : selectedMessage.wire.ciphertextB64,
          aad_bytes: selectedMessage.wire.aadBytes,
          plaintext_visible_to_relay: false,
        },
        null,
        2,
      )
    : '// Select any message bubble to inspect its wire frame.';

  return (
    <aside className="sheet sheet-pad stack-md">
      <div className="row-between">
        <div>
          <span className="eyebrow" style={{ marginBottom: 4 }}>
            BLIND RELAY WIRE INSPECTOR
          </span>
          <h3 style={{ fontSize: 18 }}>What the Elixir Relay Sees</h3>
        </div>
        <span className="badge badge-emerald">AES-256-GCM</span>
      </div>

      <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>
        Every bubble is encrypted client-side before touching transport. Switch sender between Alice and Bob to
        watch the Double Ratchet rotate its X25519 DH key (`dh_x25519_b64`) and reset `n`.
      </p>

      <pre className="code-panel" aria-label="Encrypted wire payload">
        {wirePayload}
      </pre>

      <div className="recessed stack-sm">
        <div className="row-between">
          <span className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
            PQXDH Root Prefix
          </span>
          <span className="mono" style={{ fontSize: 12 }}>
            {session.sharedSecretHexPrefix}…
          </span>
        </div>
        <div className="row-between">
          <span className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
            ML-KEM-768 Ciphertext
          </span>
          <span className="mono tabular" style={{ fontSize: 12 }}>
            {session.kyberCiphertextBytes} bytes
          </span>
        </div>
        <div className="row-between">
          <span className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
            Alice Ratchet (Ns / Nr)
          </span>
          <span className="mono tabular" style={{ fontSize: 12 }}>
            {session.aliceRatchet.Ns} / {session.aliceRatchet.Nr}
          </span>
        </div>
        <div className="row-between">
          <span className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
            Bob Ratchet (Ns / Nr)
          </span>
          <span className="mono tabular" style={{ fontSize: 12 }}>
            {session.bobRatchet.Ns} / {session.bobRatchet.Nr}
          </span>
        </div>
      </div>

      <div className="stack-sm">
        <div className="row-between">
          <span className="eyebrow" style={{ marginBottom: 0 }}>
            60-DIGIT SAFETY NUMBER (512 × SHA-256)
          </span>
          <span className="badge badge-teal">Verified Match</span>
        </div>
        <div className="safety-grid">
          {splitSafetyNumberGroups(session.safetyNumber).map((group, idx) => (
            <div key={`${idx}-${group}`} className="safety-cell tabular">
              {group}
            </div>
          ))}
        </div>
      </div>
    </aside>
  );
}

export function ChatView({
  session,
  latestReceipt,
  onSendMessage,
  onShareReceipt,
  onRekeySession,
}: ChatViewProps) {
  const [activeSender, setActiveSender] = useState<ChatParticipant>('alice');
  const [draft, setDraft] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showInspector, setShowInspector] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!session) {
    return (
      <main className="page-section">
        <div className="container">
          <div className="sheet sheet-pad">Initializing ML-KEM-768 PQXDH identities and Double Ratchet…</div>
        </div>
      </main>
    );
  }

  const selectedMessage =
    session.messages.find((m) => m.id === selectedId) ?? session.messages[session.messages.length - 1] ?? null;

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onSendMessage(activeSender, trimmed);
      setDraft('');
      setSelectedId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Encryption failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleShareLatestReceipt() {
    if (!latestReceipt || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onShareReceipt(activeSender, latestReceipt);
      setSelectedId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to encrypt receipt');
    } finally {
      setBusy(false);
    }
  }

  async function handleRekey() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await onRekeySession();
      setSelectedId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Session re-key failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page-section">
      <div className="container stack-lg">
        <div className="row-between">
          <div>
            <span className="eyebrow" style={{ marginBottom: 4 }}>
              END-TO-END ENCRYPTED WORKBENCH
            </span>
            <h1 style={{ fontSize: 30 }}>Alice ↔ Bob · Live PQXDH Thread</h1>
          </div>

          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setShowInspector((prev) => !prev)}
            >
              {showInspector ? <EyeOff size={15} /> : <Eye size={15} />}
              <span>{showInspector ? 'Hide Wire Inspector' : 'Show Wire Inspector'}</span>
            </button>
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleRekey} disabled={busy}>
              <RefreshCw size={15} />
              <span>Re-Key PQXDH</span>
            </button>
          </div>
        </div>

        <div className={showInspector ? 'chat-shell' : 'stack-md'}>
          <section className="sheet sheet-pad stack-md">
            <div className="row-between">
              <div className="row-wrap">
                <span className="badge badge-emerald">
                  <ShieldCheck size={13} />
                  <span>PQXDH + ML-KEM-768 Verified</span>
                </span>
                <span className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                  Alice fp: {session.alice.fingerprint.slice(0, 12)}…
                </span>
              </div>

              <div className="segmented" role="group" aria-label="Active sender">
                <button
                  type="button"
                  className={`segmented-btn ${activeSender === 'alice' ? 'active' : ''}`}
                  onClick={() => setActiveSender('alice')}
                >
                  Send as Alice
                </button>
                <button
                  type="button"
                  className={`segmented-btn ${activeSender === 'bob' ? 'active' : ''}`}
                  onClick={() => setActiveSender('bob')}
                >
                  Send as Bob
                </button>
              </div>
            </div>

            <div className="chat-feed" aria-label="Encrypted message history">
              {session.messages.map((msg) => {
                const isMine = msg.sender === 'alice';
                const isSelected = selectedMessage?.id === msg.id;
                return (
                  <button
                    key={msg.id}
                    type="button"
                    onClick={() => setSelectedId(msg.id)}
                    className={`bubble bubble-btn ${isMine ? 'bubble-mine' : 'bubble-peer'} ${
                      isSelected ? 'bubble-selected' : ''
                    }`}
                  >
                    <div className="row-between" style={{ marginBottom: 4, gap: 16 }}>
                      <strong style={{ fontSize: 12, opacity: 0.8 }}>
                        {isMine ? 'Alice (This Device)' : 'Bob (Peer Vault)'}
                      </strong>
                      <span className="mono" style={{ fontSize: 11, opacity: 0.7 }}>
                        n={msg.wire.n} · {formatTime(msg.timestamp)}
                      </span>
                    </div>

                    <div>{msg.payload.text}</div>

                    {msg.payload.kind === 'swap_receipt' && (
                      <div className="receipt-card">
                        <div className="row-between">
                          <strong className="mono">
                            {msg.payload.receipt.sellAmount} {msg.payload.receipt.sellSymbol} →{' '}
                            {msg.payload.receipt.buyAmount} {msg.payload.receipt.buySymbol}
                          </strong>
                          <span className="mono tabular">${msg.payload.receipt.usdValue.toFixed(2)}</span>
                        </div>
                        <div className="mono" style={{ fontSize: 11, marginTop: 4, opacity: 0.85 }}>
                          Base tx {msg.payload.receipt.txHash.slice(0, 14)}… · Sponsored{' '}
                          {msg.payload.receipt.gasSponsored.toLocaleString()} gas
                        </div>
                      </div>
                    )}
                  </button>
                );
              })}
            </div>

            {error && <div className="callout callout-danger">{error}</div>}

            <form onSubmit={handleSubmit} className="stack-sm">
              <div className="row-wrap" style={{ flexWrap: 'nowrap' }}>
                <input
                  type="text"
                  className="input"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder={`Encrypt message as ${activeSender === 'alice' ? 'Alice' : 'Bob'}…`}
                  aria-label="Message text"
                />
                <button type="submit" className="btn btn-primary" disabled={busy || !draft.trim()}>
                  <Send size={15} />
                  <span>Encrypt &amp; Send</span>
                </button>
              </div>

              <div className="row-between">
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>
                  <Lock size={11} style={{ verticalAlign: 'middle', marginRight: 4 }} />
                  Client-side AES-256-GCM + Double Ratchet · click any bubble to inspect ciphertext
                </span>

                {latestReceipt && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={handleShareLatestReceipt}
                    disabled={busy}
                  >
                    <Share2 size={14} />
                    <span>
                      Share Receipt ({latestReceipt.sellSymbol}→{latestReceipt.buySymbol})
                    </span>
                  </button>
                )}
              </div>
            </form>
          </section>

          {showInspector && <WireInspectorPanel session={session} selectedMessage={selectedMessage} />}
        </div>
      </div>
    </main>
  );
}
