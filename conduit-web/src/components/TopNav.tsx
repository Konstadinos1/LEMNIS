import { Lock, MessageSquareLock, ShieldCheck, SlidersHorizontal, Wallet } from 'lucide-react';
import type { ReactNode } from 'react';

export type ConduitRoute = 'overview' | 'chat' | 'wallet' | 'security' | 'audit';

interface NavTabItem {
  id: ConduitRoute;
  label: string;
  icon: ReactNode;
}

const NAV_ITEMS: readonly NavTabItem[] = [
  { id: 'overview', label: 'Overview', icon: <Lock size={15} /> },
  { id: 'chat', label: 'E2EE Chat', icon: <MessageSquareLock size={15} /> },
  { id: 'wallet', label: 'Smart Wallet', icon: <Wallet size={15} /> },
  { id: 'security', label: 'Passkey & Privacy', icon: <SlidersHorizontal size={15} /> },
  { id: 'audit', label: 'Security Audit', icon: <ShieldCheck size={15} /> },
];

interface TopNavProps {
  activeRoute: ConduitRoute;
  onNavigate: (route: ConduitRoute) => void;
  verifiedMessagesCount: number;
}

function ConduitMark() {
  return (
    <svg width="26" height="26" viewBox="0 0 28 28" fill="none" aria-hidden="true">
      <rect x="2" y="4" width="10" height="20" rx="2.5" fill="#12171D" />
      <rect x="16" y="4" width="10" height="20" rx="2.5" fill="#12171D" />
      <path d="M9 11H19M9 17H19" stroke="#0C6B73" strokeWidth="2.4" strokeLinecap="round" />
      <circle cx="14" cy="14" r="2.2" fill="#A87424" />
    </svg>
  );
}

export function TopNav({ activeRoute, onNavigate, verifiedMessagesCount }: TopNavProps) {
  return (
    <>
      <header className="topnav">
        <div className="container topnav-inner">
          <button type="button" className="brand" onClick={() => onNavigate('overview')}>
            <ConduitMark />
            <span>Conduit</span>
            <span className="brand-pill">BASE 8453 · PQXDH</span>
          </button>

          <nav className="nav-tabs" aria-label="Primary navigation">
            {NAV_ITEMS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`nav-tab ${activeRoute === item.id ? 'active' : ''}`}
                aria-current={activeRoute === item.id ? 'page' : undefined}
                onClick={() => onNavigate(item.id)}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.id === 'chat' && verifiedMessagesCount > 0 && (
                  <span className="badge badge-teal tabular">{verifiedMessagesCount}</span>
                )}
              </button>
            ))}
          </nav>

          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={() => onNavigate(activeRoute === 'wallet' ? 'chat' : 'wallet')}
            >
              {activeRoute === 'wallet' ? 'Open E2EE Chat' : 'Open Smart Vault'}
            </button>
          </div>
        </div>
      </header>

      <nav className="mobile-tabs" aria-label="Mobile navigation">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`nav-tab ${activeRoute === item.id ? 'active' : ''}`}
            onClick={() => onNavigate(item.id)}
          >
            {item.icon}
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
    </>
  );
}
