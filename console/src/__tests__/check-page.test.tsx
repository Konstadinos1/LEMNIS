import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';
import { readSiteCopy } from '../runtime/siteCopy';

const PAGES = ['', 'estimator', 'architecture', 'whitepaper', 'console', 'check'];
const SITE_ID = 'ryjl3-tyaaa-aaaaa-aaaba-cai';
const GATEWAY = `https://${SITE_ID}.icp.net`;
const WEB_HOST = 'https://console.example';
const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const VERSION = { commit: COMMIT, 'committed-at': '2026-12-25T23:30:00Z' };
/** Copied from the static-site program, with a shorter network key. */
const SITE_COOKIE = `ic_env=ic%5Froot%5Fkey%3D308182301d06%26PUBLIC%5FCANISTER%5FID%3Awebsite%3D${SITE_ID.replaceAll('-', '%2D')}`;

/** The browser page that vitest runs these tests in. */
declare const jsdom: { reconfigure(settings: { url: string }): void };

const arriveAt = (address: string, { tags = {}, cookie }: { tags?: Record<string, string>; cookie?: string } = {}) => {
  jsdom.reconfigure({ url: address });
  if (cookie) document.cookie = cookie;
  for (const [name, content] of Object.entries(tags)) {
    document.head.append(Object.assign(document.createElement('meta'), { name: `lemnis:${name}`, content }));
  }
};
const openCheckPage = (...arrival: Parameters<typeof arriveAt>) => {
  arriveAt(...arrival);
  window.location.hash = '#/check';
  return render(<App />);
};
const commands = () => screen.queryAllByLabelText(/^Commands/).map((block) => block.textContent).join('\n');

beforeEach(() => localStorage.clear());
afterEach(() => {
  document.cookie = 'ic_env=; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  document.head.querySelectorAll('meta[name^="lemnis:"]').forEach((tag) => tag.remove());
  jsdom.reconfigure({ url: 'http://localhost:3000/' });
  vi.unstubAllGlobals();
});

describe('where a copy of the site runs', () => {
  it.each([
    ['the Internet Computer without cookies', GATEWAY, undefined, 'internet-computer', SITE_ID],
    ['the Internet Computer under an own address', 'https://lemnis.example', SITE_COOKIE, 'internet-computer', SITE_ID],
    ['a test network', 'http://website.local.localhost:8000', SITE_COOKIE, 'test-network', SITE_ID],
    ['an ordinary web server', WEB_HOST, undefined, 'web-host', null],
    ['an ordinary web server with a damaged cookie', WEB_HOST, 'ic_env=%E0%A4%A', 'web-host', null],
  ])('recognises %s', (_, address, cookie, home, siteId) => {
    arriveAt(address, { cookie });
    expect(readSiteCopy()).toMatchObject({ home, siteId });
  });
});

describe('the "Check this site" page', () => {
  it('names the public version and gives the commands to compare it with this address', () => {
    openCheckPage(GATEWAY, { tags: VERSION });
    expect(screen.getByRole('link', { name: /0123456/ })).toHaveAttribute('href', `https://github.com/Konstadinos1/LEMNIS/commit/${COMMIT}`);
    expect(screen.getByText(/Dec 25, 2026/)).toBeInTheDocument();
    expect(commands()).toContain(`git checkout ${COMMIT}`);
    expect(commands()).toContain(`npm run check:site ${GATEWAY}`);
  });

  it('says that no page can vouch for itself, and never claims that it was checked', () => {
    const { container } = openCheckPage(GATEWAY, { tags: VERSION });
    expect(container).toHaveTextContent(/can say anything about itself/i);
    expect(container.textContent).not.toMatch(/\bverified\b|\bproven\b/i);
  });

  it('admits that the server in between can block or change the site', () => {
    const { container } = openCheckPage(GATEWAY, { tags: VERSION });
    const limits = screen.getByRole('heading', { name: 'What it does not add' }).parentElement!;
    expect(limits).toHaveTextContent(/server in between.+could block the site, or change it on the way/i);
    expect(container, 'whoever runs that server can').not.toHaveTextContent(/take it down/i);
  });

  it('links the public record of the copy on the Internet Computer', () => {
    const { unmount } = openCheckPage(GATEWAY, { tags: VERSION });
    expect(screen.getByRole('link', { name: /public record/i })).toHaveAttribute(
      'href',
      `https://dashboard.internetcomputer.org/canister/${SITE_ID}`,
    );
    unmount();
    openCheckPage('http://website.local.localhost:8000', { cookie: SITE_COOKIE });
    expect(screen.queryByRole('link', { name: /public record/i }), 'a test network has none').toBeNull();
  });

  it('leads from an ordinary web server to the copy on the Internet Computer once it exists', () => {
    const { unmount } = openCheckPage(WEB_HOST, { tags: VERSION });
    expect(screen.getByText(/planned/i)).toBeInTheDocument();
    unmount();
    openCheckPage(WEB_HOST, { tags: { 'site-id': SITE_ID } });
    expect(screen.getByRole('link', { name: `${SITE_ID}.icp.net` })).toHaveAttribute('href', GATEWAY);
    expect(screen.queryByText(/planned/i)).toBeNull();
  });

  it('warns that a copy with unpublished changes will not match', () => {
    openCheckPage(WEB_HOST, { tags: { ...VERSION, 'local-changes': 'true' } });
    expect(screen.getByText(/changes that are not public/i)).toBeInTheDocument();
    expect(commands()).toContain(COMMIT);
  });

  it('gives no commands when it does not know its version', () => {
    openCheckPage(WEB_HOST);
    expect(screen.getByText(/does not know which version it is/i)).toBeInTheDocument();
    expect(commands()).toBe('');
  });

  it('copies the commands of a step, and says so when the browser does not allow it', async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('no permission'));
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    openCheckPage(GATEWAY, { tags: VERSION });
    const compare = screen.getByRole('heading', { name: /Compare your files/ }).closest('li')!;
    const button = within(compare).getByRole('button', { name: /Copy/ });
    // Browsers give a button without a name to screen readers when its text is a live region. jsdom does not show this.
    expect(button.querySelector('[role], [aria-live]')).toBeNull();
    fireEvent.click(button);
    await waitFor(() => expect(within(compare).getByRole('status')).toHaveTextContent('Copied'));
    expect(button).toHaveTextContent('Copied');
    expect(writeText).toHaveBeenCalledWith(`npm run check:site ${GATEWAY}`);
    fireEvent.click(button);
    await waitFor(() => expect(within(compare).getByRole('status')).toHaveTextContent(/Copying is blocked/i));
  });
});

describe('the way to it', () => {
  it.each(PAGES)('is on page "%s"', async (page) => {
    arriveAt(WEB_HOST);
    window.location.hash = `#/${page}`;
    render(<App />);
    fireEvent.click(screen.getByRole('link', { name: 'Check this site' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Check this site' })).toBeInTheDocument();
    await waitFor(() => expect(document.title).toMatch(/Check this site/));
  });

  it('says that the page came from the Internet Computer only when it did', () => {
    const footer = () => screen.getByRole('contentinfo');
    const { unmount } = openCheckPage(GATEWAY);
    expect(footer()).toHaveTextContent(/came from the Internet Computer/i);
    unmount();
    openCheckPage(WEB_HOST, { tags: { 'site-id': SITE_ID } });
    expect(footer()).not.toHaveTextContent(/came from/i);
  });
});
