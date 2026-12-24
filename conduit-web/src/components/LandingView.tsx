import { ArrowRight, KeyRound, Layers, ShieldCheck } from 'lucide-react';
import type { ConduitRoute } from './TopNav';

interface LandingViewProps {
  onNavigate: (route: ConduitRoute) => void;
  safetyNumberPreview: string;
}

const PROTOCOL_METRICS = [
  { label: 'Post-Quantum KEM', value: 'ML-KEM-768', sub: '1,184 B key · 1,088 B ciphertext' },
  { label: 'Smart Wallet Network', value: 'Base (8453)', sub: 'ERC-4337 v0.7 Passkey Account' },
  { label: 'Gas Sponsorship Cap', value: '50M gas / 24h', sub: 'Pimlico Verifying Paymaster' },
  { label: 'Server Join Key', value: '0 Bytes', sub: 'E2EE fingerprint isolated from 0x' },
] as const;

const PILLARS = [
  {
    icon: <KeyRound size={20} />,
    eyebrow: 'MESSAGING CRYPTOGRAPHY',
    title: 'PQXDH + Double Ratchet in Your Browser',
    body: 'Every thread negotiates hybrid X25519 + FIPS 203 ML-KEM-768 keys, verifies Ed25519 signatures on both signed and Kyber prekeys, and ratchets per-message AES-256-GCM keys with bounded skip caps.',
  },
  {
    icon: <Layers size={20} />,
    eyebrow: 'NON-CUSTODIAL BASE VAULT',
    title: 'Passkey Smart Accounts & Gasless 0x Swaps',
    body: 'Execute curated Base allowlist swaps (USDC, EURC, WETH, cbBTC) and ERC-4337 SmartAccount.execute() transfers backed by hardware P-256 passkeys, social guardians, and scoped session keys.',
  },
  {
    icon: <ShieldCheck size={20} />,
    eyebrow: 'ZERO-JOIN PRIVACY ARCHITECTURE',
    title: 'No Server-Side Link Between Chat & Wallet',
    body: 'The blind Elixir relay authenticates only SHA-256(identityKeyDh) fingerprints over short-lived JWTs. Your on-chain 0x address never enters relay headers, Redis queues, or prekey storage.',
  },
] as const;

export function LandingView({ onNavigate, safetyNumberPreview }: LandingViewProps) {
  return (
    <main>
      <section className="hero">
        <div className="container">
          <div className="hero-grid">
            <div>
              <span className="eyebrow">CONDUIT PROTOCOL · CRYPTO × PRIVATE MESSAGING</span>
              <h1 className="hero-title">Private messaging and gasless Base wallets. Zero shared identity.</h1>
              <p className="hero-lead">
                Conduit pairs Signal-grade post-quantum E2EE chat with a non-custodial ERC-4337 Passkey Smart
                Wallet on Base. Share cryptographically verified swap receipts directly in encrypted threads
                while keeping your social graph mathematically isolated from your on-chain vault.
              </p>

              <div className="row-wrap">
                <button type="button" className="btn btn-accent" onClick={() => onNavigate('chat')}>
                  <span>Launch E2EE Chat</span>
                  <ArrowRight size={16} />
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => onNavigate('wallet')}>
                  <span>Inspect Smart Wallet</span>
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => onNavigate('audit')}>
                  <span>Run Live Security Audit</span>
                </button>
              </div>

              <div style={{ marginTop: 18 }}>
                <span className="mono" style={{ fontSize: 12, color: 'var(--ink-muted)' }}>
                  Active Session Safety Number:{' '}
                  <strong style={{ color: 'var(--ink-primary)' }}>{safetyNumberPreview}</strong>
                </span>
              </div>
            </div>

            <div className="hero-frame">
              <img
                src="/conduit-vault-hero.jpg"
                alt="Conduit dual-chamber hardware vaults bridged by an encrypted sapphire-teal channel"
              />
            </div>
          </div>

          <div className="metric-strip">
            {PROTOCOL_METRICS.map((item) => (
              <div key={item.label} className="metric-cell">
                <div className="metric-label">{item.label}</div>
                <div className="metric-value tabular">{item.value}</div>
                <div className="metric-sub">{item.sub}</div>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section style={{ paddingBottom: 72 }}>
        <div className="container">
          <div className="row-between" style={{ marginBottom: 22 }}>
            <div>
              <span className="eyebrow" style={{ marginBottom: 6 }}>
                SECURITY INVARIANTS
              </span>
              <h2 style={{ fontSize: 28 }}>Two cryptographic chambers. One verified client.</h2>
            </div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onNavigate('security')}>
              Inspect Zero-Join Boundary
            </button>
          </div>

          <div className="grid-3">
            {PILLARS.map((pillar) => (
              <article key={pillar.title} className="sheet sheet-pad stack-sm">
                <div className="row-wrap" style={{ color: 'var(--accent)' }}>
                  {pillar.icon}
                  <span className="eyebrow" style={{ marginBottom: 0 }}>
                    {pillar.eyebrow}
                  </span>
                </div>
                <h3 style={{ fontSize: 19, marginTop: 4 }}>{pillar.title}</h3>
                <p style={{ color: 'var(--ink-secondary)', fontSize: 14 }}>{pillar.body}</p>
              </article>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
