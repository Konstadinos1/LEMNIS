export const SITE_ROUTES = ['home', 'estimator', 'architecture', 'whitepaper', 'console', 'check'] as const;
export type SiteRoute = (typeof SITE_ROUTES)[number];

const CONSOLE_TABS = ['overview', 'compute', 'identity', 'storage', 'database', 'billing', 'audit'] as const;
export type ConsoleTab = (typeof CONSOLE_TABS)[number];

export interface Location {
  route: SiteRoute;
  consoleTab: ConsoleTab;
}

export function hrefOf(route: SiteRoute, consoleTab?: ConsoleTab): string {
  if (route === 'home') return '#/';
  return consoleTab ? `#/${route}/${consoleTab}` : `#/${route}`;
}

/** Anything unknown opens the home page, or the console's first tab. */
export function readLocation(hash: string): Location {
  const [route, tab] = hash.replace(/^#\/?/, '').split('/');
  return {
    route: SITE_ROUTES.find((known) => known === route) ?? 'home',
    consoleTab: CONSOLE_TABS.find((known) => known === tab) ?? 'overview',
  };
}
