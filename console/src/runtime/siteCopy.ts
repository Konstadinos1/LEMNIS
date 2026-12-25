export const SOURCE_CODE_URL = 'https://github.com/Konstadinos1/LEMNIS';

const SITE_ID = '(?:[a-z0-9]{5}-){4}[a-z0-9]{3}';
/** The Internet Computer's own addresses. They work without cookies. */
const GATEWAY_HOST = new RegExp(`^(${SITE_ID})\\.(?:icp\\.net|icp0\\.io|ic0\\.app)$`);
/** The static-site program tells every page its own ID in this cookie. */
const SITE_COOKIE = 'ic_env=';
const SITE_ID_IN_COOKIE = new RegExp(`\\bPUBLIC_CANISTER_ID:website=(${SITE_ID})\\b`);
const LOCAL_HOST = /(?:^|\.)localhost$|^127\.0\.0\.1$/;

export interface SiteCopy {
  version: { commit: string; committedAt: string; hasLocalChanges: boolean } | null;
  home: 'internet-computer' | 'test-network' | 'web-host';
  /** The ID of this copy when the Internet Computer or a test network serves it. */
  siteId: string | null;
  /** Where the copy on the Internet Computer is. Null while the site is not online there. */
  onChainUrl: string | null;
}

/** What the copy of the site that the visitor has open knows about itself. */
export function readSiteCopy(): SiteCopy {
  const { hostname } = window.location;
  const siteId = hostname.match(GATEWAY_HOST)?.[1] ?? siteIdFromCookie();
  const publishedId = factFromBuild('site-id');
  const commit = factFromBuild('commit');
  return {
    version: commit
      ? { commit, committedAt: factFromBuild('committed-at'), hasLocalChanges: factFromBuild('local-changes') === 'true' }
      : null,
    home: !siteId ? 'web-host' : LOCAL_HOST.test(hostname) ? 'test-network' : 'internet-computer',
    siteId,
    onChainUrl: publishedId ? `https://${publishedId}.icp.net` : null,
  };
}

/** Written into the page source by versionStamp.ts. Empty when the build did not know it. */
function factFromBuild(name: string): string {
  return document.querySelector<HTMLMetaElement>(`meta[name="lemnis:${name}"]`)?.content ?? '';
}

function siteIdFromCookie(): string | null {
  try {
    const own = document.cookie.split('; ').find((cookie) => cookie.startsWith(SITE_COOKIE)) ?? '';
    return decodeURIComponent(own).match(SITE_ID_IN_COOKIE)?.[1] ?? null;
  } catch {
    return null; // damaged, or the page is shown inside a frame that may not read cookies
  }
}
