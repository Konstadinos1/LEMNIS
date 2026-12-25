/// <reference types="vite/client" />
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IDL } from '@icp-sdk/core/candid';
import { beforeEach, describe, expect, it } from 'vitest';
import * as sdk from '@lemnis/sdk';
import indexHtml from '../../index.html?raw';
import notFoundHtml from '../../404.html?raw';
import { App } from '../App';
import { PROTOCOL_28_CANISTERS } from '../data/canisters';
import { manifestPresets } from '../data/manifestPresets';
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

  it('says "cloud bill" on the page, in the tab and in search results, and names all three clouds', () => {
    open('');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Move your containers. Cut your cloud bill in half.');
    const page = parse(indexHtml);
    expect(page.title).toBe('LEMNIS: move your containers, cut your cloud bill in half');
    expect(document.title).toBe(page.title);
    expect(page.querySelector('meta[name=description]')?.getAttribute('content')).toContain('AWS, Azure or Google Cloud');
  });

  it("shows the estimator's own numbers in the price tables", () => {
    const expected = sdk.referenceEstimates().map(({ label, size, clouds, lemnisMonthlyUsd }) => [
      `${label} ${size}`,
      ...sdk.CLOUD_IDS.map((id) => {
        const { monthlyUsd, threeYearMonthlyUsd } = clouds[id];
        const plan = threeYearMonthlyUsd === null ? '3-year price unknown' : `3-year plan ${sdk.formatUsd(threeYearMonthlyUsd)}`;
        return `${sdk.formatUsd(monthlyUsd)} ${plan}`;
      }),
      expect.stringMatching(`^\\${sdk.formatUsd(lemnisMonthlyUsd)} saves \\d\\d% to \\d\\d%$`),
    ]);
    const { unmount } = open('');
    const landing = screen.getByRole('table', { name: /What you would pay/i });
    const [header, ...rows] = within(landing).getAllByRole('row').map(cellsOf);
    expect(header).toEqual(['Workload', 'AWS', 'Azure', 'Google Cloud', 'LEMNIS, estimated']);
    expect(rows).toEqual(expected);
    expect(rows[0].at(-1)).toBe('$24.00 saves 52% to 62%');
    unmount();

    open('whitepaper');
    const whitepaper = screen.getByRole('table', { name: /Prices/i });
    expect(within(whitepaper).getAllByRole('row').slice(1).map(cellsOf)).toEqual(expected);
  });

  it('claims half only for work that saves half on all three clouds', () => {
    for (const id of ['web-api', 'web-api-traffic', 'h100']) {
      const row = sdk.referenceEstimates().find((candidate) => candidate.id === id)!;
      for (const cloud of sdk.CLOUD_IDS) expect(row.clouds[cloud].savedPercent, `${id} on ${cloud}`).toBeGreaterThanOrEqual(50);
    }
  });

  it.each(['', 'whitepaper'])('says on page "%s" when to stay where you are', (route) => {
    const text = open(route).container.textContent!;
    expect(text, 'three years with the cloud beat LEMNIS here').toContain(sdk.cheaperWithContract());
    expect(text, 'LEMNIS wins here, but by less than it promises').toContain(sdk.savesLessThanHalf());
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

  it.each(sdk.CLOUD_IDS)('gives examples that run on %s, without mistakes or secrets', (cloud) => {
    for (const { yaml, tagline } of manifestPresets(cloud)) {
      const { manifest, warnings } = sdk.parseLemnisYaml(yaml);
      expect(warnings).toEqual([]);
      for (const service of Object.values(manifest.services)) expect(sdk.runsOn(service).cloud).toBe(cloud);
      if (cloud !== 'aws') expect(yaml + tagline).not.toMatch(/aws|ec2|fargate/i);
    }
  });
});

const type = (field: HTMLElement, value: string) => fireEvent.change(field, { target: { value } });
const pickCloud = (name: string) => fireEvent.click(screen.getByRole('radio', { name }));
const server = () => screen.getByLabelText<HTMLInputElement>(/Server you run today/i);
const result = () => screen.getByRole('region', { name: /Estimated saving/i });

describe('savings calculator', () => {
  it.each([
    ['AWS', 'c7i.2xlarge', { cloud: 'aws', server: 'c7i.2xlarge' }],
    ['Azure', 'Standard D4as v5', { cloud: 'azure', server: 'D4as_v5' }],
    ['Google Cloud', 'N2-STANDARD-4', { cloud: 'google', server: 'n2-standard-4' }],
  ] as const)('answers for the server the visitor runs on %s today', (name, typed, starter) => {
    open('');
    const { estimate } = estimateFor({ ...starter, storageGiB: 100, egressGiB: 2_000, readBackGiB: 0 });
    pickCloud(name);
    type(server(), typed);
    type(screen.getByLabelText(/Disk/i), '100');
    type(screen.getByLabelText(/Traffic to the internet/i), '2000');
    type(screen.getByLabelText(new RegExp(`Data read from ${name}`)), '0');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(result()).toHaveTextContent(`${name}, ${sdk.CLOUDS[starter.cloud].listPrice}${sdk.formatUsd(estimate.totalCloudMonthlyUsd)}`);
    expect(result()).toHaveTextContent(sdk.formatUsd(estimate.totalLemnisMonthlyUsd));
    expect(result()).toHaveTextContent(`${estimate.totalSavedPercent}%`);
    const threeYears = estimate.totalCloudThreeYearMonthlyUsd;
    if (threeYears !== null) expect(result()).toHaveTextContent(`${name}, 3-year plan${sdk.formatUsd(threeYears)}`);
  });

  it('keeps disk and traffic when the cloud changes, and remembers the server typed for each', () => {
    open('');
    type(screen.getByLabelText(/Disk/i), '250');
    type(server(), 'r7i.xlarge');
    pickCloud('Azure');
    expect(server()).toHaveValue(sdk.CLOUDS.azure.typicalServer);
    type(server(), 'E4as_v5');
    pickCloud('AWS');
    expect(server()).toHaveValue('r7i.xlarge');
    pickCloud('Azure');
    expect(server()).toHaveValue('E4as_v5');
    expect(screen.getByLabelText(/Disk/i)).toHaveValue(250);
  });

  it('says whose server it is when the name belongs to another cloud', () => {
    open('');
    pickCloud('Azure');
    type(server(), 'm7i.large');
    expect(screen.getByRole('alert')).toHaveTextContent('m7i.large is an AWS server. Choose AWS above, or type an Azure server.');
    type(server(), 'fargate');
    expect(screen.getByRole('alert')).toHaveTextContent('fargate is an AWS service. Choose AWS above, or type an Azure server.');
  });

  it('takes a server along to the cloud it belongs to', () => {
    open('');
    pickCloud('Azure');
    type(server(), 'c7g.xlarge');
    pickCloud('AWS');
    expect(server()).toHaveValue('c7g.xlarge');
    expect(screen.queryByRole('alert')).toBeNull();
    pickCloud('Azure');
    expect(server()).toHaveValue(sdk.CLOUDS.azure.typicalServer);
  });

  it('shows no bar and no invented number for a server without a 3-year price', () => {
    open('');
    expect(within(result()).getAllByRole('term')).toHaveLength(3);
    pickCloud('Google Cloud');
    type(server(), 'f1-micro');
    expect(within(result()).getAllByRole('term')).toHaveLength(2);
    expect(result()).toHaveTextContent(/We have no 3-year price for this server/i);
    expect(result()).not.toHaveTextContent(/NaN|null|\$0\.00/);
  });

  it('keeps the last answer, says which server it is for, and suggests a close match for one without a price', () => {
    open('');
    const before = result().textContent;
    expect(before).toContain('An estimate for m7i.large until a provider bids.');
    type(server(), 'm5d.large');
    expect(screen.getByRole('alert')).toHaveTextContent(/no price for "m5d\.large".*m5\.large/i);
    expect(server()).toBeInvalid();
    expect(result().textContent).toBe(before);
  });

  it.each([
    ['AWS', 'p5.48xlarge'],
    ['Azure', 'Standard_NC40ads_H100_v5'],
    ['Google Cloud', 'a3-highgpu-8g'],
  ])('leads from a GPU server on %s to the example that has one: %s', (name, typed) => {
    open('');
    pickCloud(name);
    type(server(), typed);
    expect(screen.getByRole('alert')).toHaveTextContent('This is a GPU server. The full estimate has an H100 example to start from.');
  });

  it.each([
    ['AWS', 'm7i', /for example m7i\.large/i],
    ['Azure', 'Standard_D', /for example D2as_v5/i],
    ['Google Cloud', '', /for example e2-standard-2/i],
  ])('does not call a half-typed %s name wrong: "%s"', (name, typed, hint) => {
    open('');
    pickCloud(name);
    type(server(), typed);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText(hint)).toBeInTheDocument();
  });

  it.each(['-5', '', '1e30'])('explains a disk size it cannot use: %j', (value) => {
    open('');
    type(screen.getByLabelText(/Disk/i), value);
    expect(screen.getByRole('alert')).toHaveTextContent(/disk/i);
  });

  it('never shows a saving that the price limit would refuse without saying so', () => {
    open('');
    type(server(), 't3.nano');
    expect(screen.getByText(/server alone is cheaper on AWS; the saving comes from its traffic/i)).toBeInTheDocument();
    type(server(), 't3.medium');
    expect(screen.getByText(/server alone saves less than half/i)).toBeInTheDocument();
    type(server(), 'm7i.large');
    expect(screen.queryByText(/server alone/i)).toBeNull();
  });

  it.each([
    ['AWS', 't3.nano'],
    ['Azure', 'B1ls'],
    ['Google Cloud', 'e2-micro'],
  ])('says when %s would be cheaper', (name, small) => {
    open('');
    pickCloud(name);
    type(screen.getByLabelText(/Traffic to the internet/i), '0');
    type(screen.getByLabelText(/Data read from/i), '0');
    type(server(), small);
    expect(result()).toHaveTextContent(new RegExp(`${name} would be cheaper, by about \\$`));
  });

  it('opens the full estimate with the same cloud and server', async () => {
    open('');
    pickCloud('Azure');
    type(server(), 'E4as_v5');
    fireEvent.click(screen.getByRole('button', { name: /See the full estimate/i }));
    const editor = await screen.findByLabelText<HTMLTextAreaElement>(/lemnis\.yaml/i);
    expect(sdk.parseLemnisYaml(editor.value).manifest.services.api).toMatchObject({ cpu: 4, memory: '32Gi', today: { azure: 'E4as_v5' } });
    expect(screen.getByRole('radio', { name: 'Azure' })).toBeChecked();
    expect(server()).toHaveValue('E4as_v5');
    const headers = within(screen.getByRole('table', { name: /Estimate by service/i })).getAllByRole('columnheader');
    expect(headers.map((header) => header.textContent)).toEqual(['Service', 'On Azure today', 'Azure / month', 'LEMNIS / month', 'Saved', 'Price limit']);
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
    edit(manifestPresets('aws')[2].yaml);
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

  it.each(['Azure', 'Google Cloud'])('compares the examples with %s once the visitor picks it', (name) => {
    open('estimator');
    const saving = screen.getByRole('region', { name: /Your saving/i });
    pickCloud(name);
    expect(saving).toHaveTextContent(new RegExp(`acme-saas-api would cost${name}, `));
    fireEvent.click(screen.getByRole('button', { name: 'H100 inference' }));
    expect(saving).toHaveTextContent(new RegExp(`neural-inference would cost${name}, `));
    expect(saving).not.toHaveTextContent('AWS');
  });

  it('leaves a file alone that the visitor has changed when they pick another cloud', () => {
    open('estimator');
    const editor = screen.getByLabelText<HTMLTextAreaElement>(/lemnis\.yaml/i);
    const own = editor.value.replace('cpu: 2', 'cpu: 4');
    edit(own);
    pickCloud('Azure');
    expect(editor).toHaveValue(own);
  });

  it('takes the cloud along to the examples in the demo console', async () => {
    open('estimator');
    pickCloud('Azure');
    fireEvent.click(screen.getByRole('button', { name: /Try it in the demo console/i }));
    await screen.findByRole('heading', { name: 'Deploy containers' });
    fireEvent.click(screen.getByRole('button', { name: 'H100 inference' }));
    expect(screen.getByLabelText<HTMLTextAreaElement>(/lemnis\.yaml/i).value).toMatch(/project: neural-inference[^]*today: azure/);
  });

  it.each([
    ['AWS', 'fargate', 'aws: fargate'],
    ['Google Cloud', 'e2-standard-4', 'google: e2-standard-4'],
  ])('starts the file from a server on %s', (name, typed, expected) => {
    open('estimator');
    pickCloud(name);
    type(server(), typed);
    fireEvent.click(screen.getByRole('button', { name: /Start from this server/i }));
    expect(screen.getByLabelText<HTMLTextAreaElement>(/lemnis\.yaml/i).value).toContain(expected);
  });

  it('names the cloud in every row when a project runs on two', () => {
    open('estimator');
    edit(`project: two-clouds
region: us-east
services:
  api: { image: "app:1", cpu: 2, memory: 8Gi, today: { azure: D2as_v5 }, usage: { egress: 1Ti } }
  jobs: { image: "app:1", cpu: 2, memory: 8Gi, today: google, usage: { from_google: 100Gi } }
`);
    const table = screen.getByRole('table', { name: /Estimate by service/i });
    const [header, ...rows] = within(table).getAllByRole('row').map(cellsOf);
    expect(header.slice(1, 3)).toEqual(['Where it runs today', 'Cloud / month']);
    expect(rows.map(([first, second]) => [first, second])).toEqual([
      [expect.stringMatching(/^api/), 'Azure: D2as_v5 (runs today)'],
      [expect.stringMatching(/^jobs/), expect.stringMatching(/^Google Cloud: .*\(cheapest fit\)$/)],
      ['Traffic to the internet', 'Azure: 1,024 GiB'],
      ['Data read from Google Cloud, still paid to Google Cloud', '100 GiB'],
      ['Total', '–'],
    ]);
    const saving = screen.getByRole('region', { name: /Your saving/i });
    expect(saving).toHaveTextContent('Azure and Google Cloud, pay as you go');
    expect(saving).toHaveTextContent(/Azure prices were published .*Google Cloud prices were published/);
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
