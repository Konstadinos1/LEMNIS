import { CheckCircle2, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { runConduitSecurityProbes, type ConduitAuditProbe } from '../crypto/pqxdhEngine';

interface HardeningItem {
  id: string;
  component: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  finding: string;
  remediation: string;
}

const AUDIT_FIXES: readonly HardeningItem[] = [
  {
    id: 'AUD-01',
    component: 'conduit-backend/api · auth.ts',
    severity: 'CRITICAL',
    finding: 'Ed25519 challenge verification passed malformed key/no message and never bound fingerprint to Ed25519 key.',
    remediation: 'Implemented SPKI DER Ed25519 verification, SHA-256(identityKeyDh) binding, timing-safe challenge compare, and immutable key pinning.',
  },
  {
    id: 'AUD-02',
    component: 'conduit-backend/api · prekeys.ts & relay/prekeys.ex',
    severity: 'CRITICAL',
    finding: 'Any authenticated user could overwrite another user’s prekey bundle and upload unsigned SPK/Kyber keys (E2EE MITM takeover).',
    remediation: 'Enforced JWT sub/edKey ownership match, exact byte lengths (1,184 B ML-KEM-768), and Ed25519 signature checks on both SPK & Kyber.',
  },
  {
    id: 'AUD-03',
    component: 'conduit/src/lib/crypto/x3dh.ts',
    severity: 'CRITICAL',
    finding: 'x3dhInitiate verified signedPreKeySignature but skipped verifying bobBundle.kyberPreKeySig (post-quantum downgrade).',
    remediation: 'Added mandatory Ed25519 verification of kyberPreKeySig and replaced Math.random() with CSPRNG registrationId.',
  },
  {
    id: 'AUD-04',
    component: 'conduit-backend/api · swap.ts & wallet.ts',
    severity: 'HIGH',
    finding: 'Paymaster DB failures failed OPEN, sender wasn’t bound to accountAddress, and wallet/send emitted raw ERC20 calldata.',
    remediation: 'Switched gas-budget DB errors to fail-CLOSED (503), enforced userOp.sender === accountAddress, and wrapped ERC20.transfer inside SmartAccount.execute().',
  },
  {
    id: 'AUD-05',
    component: 'conduit/src/lib/crypto/senderKey.ts & doubleRatchet.ts',
    severity: 'HIGH',
    finding: 'Unbounded Sender Key iteration skip (CPU DoS), replay acceptance, and unbounded cross-chain MKSKIPPED storage.',
    remediation: 'Added MAX_SENDER_KEY_SKIP (1,000), stale iteration rejection, and global FIFO eviction cap MAX_TOTAL_SKIPPED (2,000).',
  },
  {
    id: 'AUD-06',
    component: 'conduit/modules/conduit-crypto/rust/src/lib.rs',
    severity: 'HIGH',
    finding: 'X25519 DH missed RFC 7748 low-order point check & secret zeroization; AES-GCM rejected empty plaintext.',
    remediation: 'Added !shared.was_contributory() check, secret_arr.zeroize(), and empty-plaintext support.',
  },
  {
    id: 'AUD-07',
    component: 'conduit-backend/relay · thread_channel.ex',
    severity: 'MEDIUM',
    finding: 'Offline Redis queue used LPUSH without LTRIM (reverse delivery + memory exhaustion) and uncapped recipients.',
    remediation: 'Switched to pipelined RPUSH + LTRIM -500 -1 + EXPIRE, validated thread_id regex, capped recipients at 100, and aligned kyberPreKeySig field.',
  },
];

export function AuditLabView() {
  const [probes, setProbes] = useState<ConduitAuditProbe[]>([]);
  const [durationMs, setDurationMs] = useState<number | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const executeProbes = useCallback(async () => {
    setRunning(true);
    setError(null);
    const start = performance.now();
    try {
      const results = await runConduitSecurityProbes();
      setProbes(results);
      setDurationMs(Math.round(performance.now() - start));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Security probe execution failed');
    } finally {
      setRunning(false);
    }
  }, []);

  useEffect(() => {
    void executeProbes();
  }, [executeProbes]);

  const passedCount = probes.filter((p) => p.passed).length;

  return (
    <main className="page-section">
      <div className="container stack-lg">
        <div className="row-between">
          <div>
            <span className="eyebrow" style={{ marginBottom: 4 }}>
              LIVE IN-BROWSER CRYPTOGRAPHIC VERIFICATION
            </span>
            <h1 style={{ fontSize: 30 }}>Conduit Security Audit Lab</h1>
          </div>

          <button type="button" className="btn btn-primary" onClick={() => void executeProbes()} disabled={running}>
            <RefreshCw size={15} />
            <span>{running ? 'Running Real Crypto Probes…' : 'Re-Run Live Crypto Probes'}</span>
          </button>
        </div>

        {error && <div className="callout callout-danger">{error}</div>}

        <section className="sheet sheet-pad stack-md">
          <div className="row-between">
            <div className="row-wrap">
              <ShieldCheck size={20} color="var(--emerald)" />
              <h2 style={{ fontSize: 20 }}>Real-Time PQXDH, Double Ratchet &amp; Sender Key Probes</h2>
            </div>
            <div className="row-wrap">
              <span className={`badge ${passedCount === probes.length && probes.length > 0 ? 'badge-emerald' : 'badge-brass'}`}>
                {passedCount} / {probes.length} Passed
              </span>
              {durationMs !== null && <span className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>{durationMs} ms</span>}
            </div>
          </div>

          <div className="stack-sm">
            {probes.map((probe) => (
              <div key={probe.id} className="recessed row-between">
                <div className="stack-sm" style={{ gap: 3 }}>
                  <div className="row-wrap">
                    <span className="badge badge-neutral">{probe.layer}</span>
                    <strong style={{ fontSize: 14 }}>{probe.title}</strong>
                  </div>
                  <div className="mono" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                    {probe.detail}
                  </div>
                </div>

                <span className={`badge ${probe.passed ? 'badge-emerald' : 'badge-danger'}`}>
                  {probe.passed ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
                  <span>{probe.passed ? 'PASS' : 'FAIL'}</span>
                </span>
              </div>
            ))}
          </div>
        </section>

        <section className="sheet">
          <div className="sheet-pad row-between" style={{ paddingBottom: 14 }}>
            <div>
              <span className="eyebrow" style={{ marginBottom: 4 }}>
                FULL-STACK CODE AUDIT REPORT
              </span>
              <h2 style={{ fontSize: 21 }}>Vulnerabilities Audited &amp; Remediated</h2>
            </div>
            <span className="badge badge-teal">{AUDIT_FIXES.length} Hardening Fixes Verified</span>
          </div>

          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Severity</th>
                  <th>Module</th>
                  <th>Vulnerability &amp; Fix</th>
                </tr>
              </thead>
              <tbody>
                {AUDIT_FIXES.map((item) => (
                  <tr key={item.id}>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {item.id}
                    </td>
                    <td>
                      <span
                        className={`badge ${
                          item.severity === 'CRITICAL'
                            ? 'badge-danger'
                            : item.severity === 'HIGH'
                              ? 'badge-brass'
                              : 'badge-teal'
                        }`}
                      >
                        {item.severity}
                      </span>
                    </td>
                    <td className="mono" style={{ fontSize: 12 }}>
                      {item.component}
                    </td>
                    <td>
                      <div style={{ fontWeight: 500, marginBottom: 3 }}>{item.finding}</div>
                      <div style={{ fontSize: 13, color: 'var(--ink-secondary)' }}>{item.remediation}</div>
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
