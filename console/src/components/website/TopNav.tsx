import { type KeyboardEvent, useRef, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { type SiteRoute, hrefOf } from '../../routes';

const LINKS = [
  { route: 'home', id: 'nav-platform', label: 'Home' },
  { route: 'estimator', id: 'nav-estimator', label: 'Estimator' },
  { route: 'architecture', id: 'nav-architecture', label: 'How it is built' },
  { route: 'whitepaper', id: 'nav-whitepaper', label: 'Whitepaper' },
  { route: 'console', id: 'nav-launch-console', label: 'Demo console' },
] as const;

export function TopNav({ currentRoute }: { currentRoute: SiteRoute }) {
  const [isOpen, setIsOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  function closeOnEscape(event: KeyboardEvent) {
    if (!isOpen || event.key !== 'Escape') return;
    setIsOpen(false);
    menuButton.current?.focus();
  }

  return (
    <header className="topnav" onKeyDown={closeOnEscape}>
      <div className="container topnav-inner">
        <Brand />

        <button
          ref={menuButton}
          type="button"
          className="btn btn-secondary btn-sm menu-button"
          aria-expanded={isOpen}
          aria-controls="site-menu"
          onClick={() => setIsOpen((open) => !open)}
        >
          {isOpen ? <X size={16} aria-hidden="true" /> : <Menu size={16} aria-hidden="true" />} Menu
        </button>

        <nav id="site-menu" className={isOpen ? 'nav-links is-open' : 'nav-links'} aria-label="Pages">
          <Links currentRoute={currentRoute} onChoose={() => setIsOpen(false)} />
        </nav>
      </div>
    </header>
  );
}

function Links({ currentRoute, onChoose }: { currentRoute: SiteRoute; onChoose: () => void }) {
  return LINKS.map(({ route, id, label }) => (
    <a
      key={id}
      id={id}
      href={hrefOf(route)}
      className={route === 'console' ? 'nav-link nav-cta' : 'nav-link'}
      aria-current={route === currentRoute ? 'page' : undefined}
      onClick={onChoose}
    >
      {label}
    </a>
  ));
}

function Brand() {
  return (
    <a id="nav-brand-home" className="brand-mark" href={hrefOf('home')} aria-label="LEMNIS home">
      <svg width="28" height="18" viewBox="0 0 28 18" fill="none" aria-hidden="true">
        <path
          d="M7.5 3.2C4.4 3.2 2 5.8 2 9s2.4 5.8 5.5 5.8c3.6 0 5.5-3.4 6.5-5.8 1-2.4 2.9-5.8 6.5-5.8 3.1 0 5.5 2.6 5.5 5.8s-2.4 5.8-5.5 5.8c-3.6 0-5.5-3.4-6.5-5.8-1-2.4-2.9-5.8-6.5-5.8Z"
          stroke="currentColor"
          strokeWidth="2.3"
          strokeLinecap="round"
        />
        <circle cx="20.5" cy="9" r="2.2" fill="var(--accent)" />
      </svg>
      LEMNIS
    </a>
  );
}
