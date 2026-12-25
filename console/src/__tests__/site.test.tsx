/// <reference types="vite/client" />
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDL } from '@icp-sdk/core/candid';
import { beforeEach, describe, expect, it } from 'vitest';
import * as sdk from '@lemnis/sdk';
import indexHtml from '../../index.html?raw';
import notFoundHtml from '../../404.html?raw';
import { App } from '../App';
import { PROTOCOL_28_CANISTERS } from '../data/canisters';
import { MANIFEST_PRESETS } from '../data/manifestPresets';
import { WHITEPAPER_SECTIONS } from '../data/whitepaperContent';
import { SITE_ROUTES, readLocation } from '../routes';

const ROUTES = ['', 'estimator', 'architecture', 'whitepaper', 'console', 'check'];
const HTML_FILES = { 'index.html': indexHtml, '404.html': notFoundHtml };
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

const open = (route: string) => {
  window.location.hash = `#/${route}`;
  return render(<App />);
};
const click = (id: string) => fireEvent.click(document.getElementById(id)!);
const cellsOf = (row: HTMLElement) => [...row.children].map((cell) => cell.textContent);

beforeEach(() => {
  localStorage.clear();
  window.location.hash = '#/';
});

describe('what the site claims', () => {
  it.each(Object.entries(HTML_FILES))('loads nothing from other websites in %s', (_, html) => {
    expect(html).toContain('/fonts/');
    expect(html).not.toContain('//');
  });

  it.each(Object.entries(HTML_FILES))('has nothing in %s that the browser rules in public/_headers would block', (_, html) => {
    expect(parse(html).querySelectorAll('script:not([src]), style, [style], [onclick], [onload]')).toHaveLength(0);
  });

  it('leads from an address that does not exist to every page', () => {
    const links = [...parse(notFoundHtml).querySelectorAll('main a')].map((link) => link.getAttribute('href')!);
    expect(links.every((href) => href.startsWith('/'))).toBe(true);
    const routes = links.map((href) => readLocation(new URL(href, 'https://lemnis.example').hash).route);
    expect(new Set(routes)).toEqual(new Set(SITE_ROUTES));
  });

  it.each(ROUTES)('page "%s" makes no claim nobody can back up', (route) => {
    const text = open(route).container.textContent ?? '';
    expect(text).not.toMatch(/\baudited\b/i);
    expect(text).not.toMatch(/\bSLA\b|zero.warning|guarantee/i);
  });

  it('says on the first screen that real deployments are not open yet', () => {
    open('');
    expect(screen.getByText(/Real deployments are not open yet/i)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /not on sale yet/i })).toBeInTheDocument();
  });

  it("shows the estimator's own numbers in the price tables", () => {
    const expected = sdk.referenceEstimates().map((row) => [
      expect.stringContaining(row.label),
      sdk.formatUsd(row.clouds.aws.monthlyUsd),
      sdk.formatUsd(row.clouds.aws.threeYearMonthlyUsd!),
      sdk.formatUsd(row.lemnisMonthlyUsd),
      `${row.clouds.aws.savedPercent}%`,
    ]);
    const { unmount } = open('');
    const landing = screen.getByRole('table', { name: /What you would pay/i });
    expect(within(landing).getAllByRole('row').slice(1).map(cellsOf)).toEqual(expected);
    unmount();

    open('whitepaper');
    const whitepaper = screen.getByRole('table', { name: /Prices/i });
    expect(within(whitepaper).getAllByRole('row').slice(1).map(cellsOf)).toEqual(expected);
  });

  it('says when to stay on AWS and when to move only while the prices agree', () => {
    const [webApi, h100, a100] = (['web-api', 'h100', 'a100'] as const).map(
      (id) => sdk.referenceEstimates().find((row) => row.id === id)!,
    );
    expect(webApi.clouds.aws.savedPercent, 'the headline: half').toBeGreaterThanOrEqual(50);
    expect(h100.clouds.aws.savedPercent, 'the headline: half').toBeGreaterThanOrEqual(50);
    expect(h100.clouds.aws.threeYearMonthlyUsd, 'AWS wins on a 3-year H100').toBeLessThan(h100.lemnisMonthlyUsd);
    expect(a100.clouds.aws.savedPercent, 'an A100 is below the promise').toBeLessThan(50);
    expect(sdk.FILE_STORAGE_COMPARISON.s3MonthlyUsd, 'files belong on S3').toBeLessThan(sdk.FILE_STORAGE_COMPARISON.icpMonthlyUsd);
  });

  it('lists only canister methods that exist, with the right kind', () => {
    for (const { id, methods } of PROTOCOL_28_CANISTERS) {
      const factory = sdk[`${id}IdlFactory` as keyof typeof sdk] as unknown as IDL.InterfaceFactory;
      const real = new Map(factory({ IDL })._fields.map(([name, fn]) => [name, fn.annotations.includes('query') ? 'query' : 'update']));
      for (const { name, kind } of methods) {
        for (const single of name.split(' / ')) expect([single, real.get(single)]).toEqual([single, kind]);
      }
    }
  });

  it('gives no secret-looking or unparsable example', () => {
    for (const { yaml } of MANIFEST_PRESETS) expect(sdk.parseLemnisYaml(yaml).warnings).toEqual([]);
  });
});

describe('savings calculator', () => {
  const instance = () => screen.getByLabelText(/AWS server/i);
  const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });

  it('answers for the server the visitor runs today', () => {
    open('');
    const { estimate } = estimateFor({ server: 'c7i.2xlarge', storageGiB: 100, egressGiB: 2_000, readBackGiB: 0 });
    type(instance(), 'c7i.2xlarge');
    type(screen.getByLabelText(/Disk/i), '100');
    type(screen.getByLabelText(/Traffic to the internet/i), '2000');
    type(screen.getByLabelText(/Data read from AWS/i), '0');
    const result = screen.getByRole('region', { name: /Estimated saving/i });
    expect(result).toHaveTextContent(sdk.formatUsd(estimate.totalCloudMonthlyUsd));
    expect(result).toHaveTextContent(sdk.formatUsd(estimate.totalCloudThreeYearMonthlyUsd!));
    expect(result).toHaveTextContent(sdk.formatUsd(estimate.totalLemnisMonthlyUsd));
    expect(result).toHaveTextContent(`${estimate.totalSavedPercent}%`);
  });

  it('keeps the last answer and suggests a close match for a server it has no price for', () => {
    open('');
    const before = screen.getByRole('region', { name: /Estimated saving/i }).textContent;
    type(instance(), 'm5d.large');
    expect(screen.getByRole('alert')).toHaveTextContent(/no price for "m5d\.large".*m5\.large/i);
    expect(instance()).toBeInvalid();
    expect(screen.getByRole('region', { name: /Estimated saving/i }).textContent).toBe(before);
  });

  it('does not call a half-typed name wrong', () => {
    open('');
    type(instance(), 'm7i');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(/for example m7i\.large/i)).toBeInTheDocument();
  });

  it.each(['-5', '', '1e30'])('explains a disk size it cannot use: %j', (value) => {
    open('');
    type(screen.getByLabelText(/Disk/i), value);
    expect(screen.getByRole('alert')).toHaveTextContent(/disk/i);
  });

  it('never shows a saving that the price limit would refuse without saying so', () => {
    open('');
    type(instance(), 't3.nano');
    expect(screen.getByText(/server alone is cheaper on AWS; the saving comes from its traffic/i)).toBeInTheDocument();
    type(instance(), 't3.medium');
    expect(screen.getByText(/server alone saves less than half/i)).toBeInTheDocument();
    type(instance(), 'm7i.large');
    expect(screen.queryByText(/server alone/i)).toBeNull();
  });

  it('says when AWS would be cheaper', () => {
    open('');
    type(screen.getByLabelText(/Traffic to the internet/i), '0');
    type(screen.getByLabelText(/Data read from AWS/i), '0');
    type(instance(), 't3.nano');
    expect(screen.getByRole('region', { name: /Estimated saving/i })).toHaveTextContent(/AWS would be cheaper, by about \$/);
  });

  it('opens the full estimate with the same server', async () => {
    open('');
    type(instance(), 'r7i.xlarge');
    fireEvent.click(screen.getByRole('button', { name: /See the full estimate/i }));
    const editor = await screen.findByLabelText<HTMLTextAreaElement>(/lemnis\.yaml/i);
    expect(sdk.parseLemnisYaml(editor.value).manifest.services.api).toMatchObject({ cpu: 4, memory: '32Gi', today: { aws: 'r7i.xlarge' } });
    expect(screen.getByLabelText(/AWS server/i)).toHaveValue('r7i.xlarge');
  });
});

describe('estimator page', () => {
  const TOO_MANY_CPUS = 'project: my-app\nservices:\n  api: { image: "app:1", cpu: 500, memory: 8Gi }\n';
  const edit = (value: string) => fireEvent.change(screen.getByLabelText(/lemnis\.yaml/i), { target: { value } });

  it('shows the saving and the price limit of each service, and the Akash file', () => {
    open('estimator');
    const table = screen.getByRole('table', { name: /Estimate by service/i });
    expect(within(table).getAllByRole('columnheader').map((header) => header.textContent)).toEqual([
      'Service', 'On AWS today', 'AWS / month', 'LEMNIS / month', 'Saved', 'Price limit',
    ]);
    click('tab-sdl');
    expect(screen.getByText(/denom: uact/i)).toBeInTheDocument();
  });

  it('keeps the last answer and the chosen view while the file has a mistake', () => {
    open('estimator');
    const saving = screen.getByRole('region', { name: /Your saving/i });
    click('tab-sdl');
    edit(TOO_MANY_CPUS);
    expect(screen.getByRole('alert')).toHaveTextContent(/services\.api\.cpu/i);
    expect(saving).toHaveTextContent(/acme-saas-api would cost/i);
    expect(saving).toHaveTextContent(/last version without mistakes/i);
    expect(within(saving).getByRole('button', { name: /demo console/i })).toBeDisabled();
    edit(MANIFEST_PRESETS[2].yaml);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(saving).not.toHaveTextContent(/last version without mistakes/i);
    expect(screen.getByText(/denom: uact/i)).toBeInTheDocument();
  });

  it('says where the saving will appear when the file is wrong from the start', async () => {
    open('estimator');
    edit(TOO_MANY_CPUS);
    click('nav-architecture');
    await screen.findByRole('heading', { level: 1, name: /built/i });
    click('nav-estimator');
    expect(await screen.findByText(/Your saving appears here/i)).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('starts the file from an AWS server', () => {
    open('estimator');
    fireEvent.change(screen.getByLabelText(/AWS server/i), { target: { value: 'fargate' } });
    fireEvent.click(screen.getByRole('button', { name: /Start from this server/i }));
    expect(screen.getByLabelText<HTMLTextAreaElement>(/lemnis\.yaml/i).value).toContain('aws: fargate');
  });
});

describe('getting around', () => {
  it('opens every page from the menu, names it, and moves focus to it', async () => {
    open('');
    for (const [link, heading, title] of [
      ['nav-estimator', /See what you would save/i, /Estimator/],
      ['nav-architecture', /How LEMNIS is built/i, /How it is built/],
      ['nav-whitepaper', /LEMNIS whitepaper/i, /Whitepaper/],
      ['nav-launch-console', /Demo console/i, /Demo console/],
      ['nav-brand-home', /Move your containers/i, /LEMNIS/],
    ] as const) {
      click(link);
      expect(await screen.findByRole('heading', { level: 1, name: heading })).toBeInTheDocument();
      await waitFor(() => expect(document.title).toMatch(title));
      expect(screen.getByRole('main')).toHaveFocus();
    }
  });

  it('has a phone menu that says whether it is open and closes after a choice or Escape', async () => {
    open('');
    const menu = screen.getByRole('button', { name: /menu/i });
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(menu);
    expect(menu).toHaveAttribute('aria-expanded', 'true');
    fireEvent.keyDown(document.getElementById('nav-estimator')!, { key: 'Escape' });
    expect(menu).toHaveAttribute('aria-expanded', 'false');
    expect(menu).toHaveFocus();
    fireEvent.click(menu);
    click('nav-estimator');
    expect(await screen.findByRole('heading', { level: 1, name: /See what you would save/i })).toBeInTheDocument();
    expect(menu).toHaveAttribute('aria-expanded', 'false');
  });

  it('finds whitepaper sections and says when nothing matches', () => {
    open('whitepaper');
    const search = screen.getByRole('searchbox', { name: /search/i });
    fireEvent.change(search, { target: { value: 'governance' } });
    expect(screen.getAllByRole('article')).toHaveLength(1);
    fireEvent.change(search, { target: { value: 'zzzz' } });
    expect(screen.queryAllByRole('article')).toHaveLength(0);
    expect(screen.getByText(/No section mentions/i)).toBeInTheDocument();
    fireEvent.change(search, { target: { value: '' } });
    expect(screen.getAllByRole('article')).toHaveLength(WHITEPAPER_SECTIONS.length);
  });
});

function estimateFor(options: sdk.StarterOptions) {
  const yaml = sdk.createStarterManifestYaml('my-app', options);
  return { yaml, estimate: sdk.estimateProjectSavings(sdk.parseLemnisYaml(yaml).manifest) };
}
