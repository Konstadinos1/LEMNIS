import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App';

const TABS = ['overview', 'compute', 'identity', 'storage', 'database', 'billing', 'audit'];
const A100 = `project: demo-app
services:
  model: { image: "app:1", cpu: 8, memory: 32Gi, gpu: { model: a100, count: 1 } }
`;

const openTab = async (tab: string) => {
  const link = document.getElementById(`console-nav-${tab}`)!;
  fireEvent.click(link);
  await waitFor(() => expect(link).toHaveAttribute('aria-current', 'page'));
};
const signInAs = (id: string) => fireEvent.change(screen.getByLabelText(/Signed in as/i), { target: { value: id } });
const press = (name: RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const fill = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const notice = () => screen.getByRole('status', { name: /Last action/i });

beforeEach(() => {
  localStorage.clear();
  window.location.hash = '#/console';
  render(<App />);
});
afterEach(() => {
  vi.useRealTimers();
});

describe('demo console', () => {
  it('says on every screen that nothing here is real', async () => {
    for (const tab of TABS) {
      await openTab(tab);
      expect(screen.getByText(/Nothing is deployed and nobody is charged/i)).toBeInTheDocument();
    }
  });

  it('names every control', async () => {
    for (const tab of TABS) {
      await openTab(tab);
      for (const control of document.querySelectorAll('main button, main input, main select, main textarea')) {
        expect(control, control.outerHTML.slice(0, 160)).toHaveAccessibleName();
      }
    }
  });

  it('refuses a service no provider would run below the limit, then runs it once the limit is raised', async () => {
    await openTab('compute');
    fill(/lemnis\.yaml/i, A100);
    press(/^Deploy$/);
    expect(notice()).toHaveTextContent(/No bid below your limit/i);
    fill(/lemnis\.yaml/i, A100.replace('count: 1 }', 'count: 1 }, max_monthly_price: 1500'));
    press(/^Deploy$/);
    expect(notice()).toHaveTextContent(/1 service is running/i);
    const [newest] = within(screen.getByRole('table', { name: /Containers/i })).getAllByRole('row').slice(1);
    expect(newest).toHaveTextContent(/demo-app\/model.*running/i);
  });

  it('shows a mistake in the file without changing anything', async () => {
    await openTab('compute');
    const rows = () => within(screen.getByRole('table', { name: /Containers/i })).getAllByRole('row').length;
    const before = rows();
    fill(/lemnis\.yaml/i, 'project: x');
    press(/^Deploy$/);
    expect(notice()).toHaveTextContent(/services/i);
    expect(rows()).toBe(before);
  });

  it('clears good news by itself but keeps a refusal until it is dismissed', async () => {
    await openTab('compute');
    vi.useFakeTimers();
    const waitAMinute = () => act(() => vi.advanceTimersByTime(60_000));
    press(/^Deploy$/);
    expect(notice()).toHaveTextContent(/1 service is running/i);
    waitAMinute();
    expect(notice()).toBeEmptyDOMElement();
    fill(/lemnis\.yaml/i, 'project: x');
    press(/^Deploy$/);
    waitAMinute();
    expect(notice()).toHaveTextContent(/services/i);
    press(/Dismiss/i);
    expect(notice()).toBeEmptyDOMElement();
  });

  it('shows no address or price for a container that is closed', async () => {
    await openTab('compute');
    press(/Close acme-saas-api\/api/i);
    const row = screen.getByRole('row', { name: /acme-saas-api\/api/i });
    expect(row).toHaveTextContent('closed');
    expect(row).not.toHaveTextContent(/https:|\$24\.00/);
  });

  it('offers only the actions that can work on an instance', async () => {
    await openTab('compute');
    const actions = () =>
      within(screen.getByRole('table', { name: /Instances/i }))
        .queryAllByRole('button')
        .map((button) => button.textContent);
    expect(actions()).toEqual(['Stop compute-0', 'Terminate compute-0']);
    press(/Stop compute-0/i);
    expect(actions()).toEqual(['Start compute-0', 'Terminate compute-0']);
    press(/Terminate compute-0/i);
    expect(actions()).toEqual([]);
  });

  it('keeps a stranger out of everything', async () => {
    signInAs('attacker');
    expect(screen.getByText(/No containers are running/i)).toBeInTheDocument();
    await openTab('storage');
    expect(screen.queryByText('routes.json')).toBeNull();
    await openTab('database');
    expect(screen.queryByText(/new-checkout/)).toBeNull();
    await openTab('identity');
    expect(screen.queryByText('Acme Cloud Ops')).toBeNull();
  });

  it('invites a person with a code that works once', async () => {
    await openTab('identity');
    press(/Create invite code/i);
    const code = screen.getByTestId('invite-code').textContent!;
    expect(code).toMatch(/^lmn_[0-9a-f]{32}$/);
    signInAs('attacker');
    fill(/Invite code/i, code);
    press(/^Join$/);
    expect(notice()).toHaveTextContent(/Joined Acme Cloud Ops/i);
    expect(screen.getByText('Acme Cloud Ops')).toBeInTheDocument();
    fill(/Invite code/i, code);
    press(/^Join$/);
    expect(notice()).toHaveTextContent(/Invalid or expired link code/i);
  });

  it('lets only the account owner add credit or change the markup', async () => {
    await openTab('billing');
    signInAs('developer');
    press(/Add credit/i);
    expect(notice()).toHaveTextContent(/only canister controllers/i);
    signInAs('controller');
    fill(/Markup/i, '30');
    press(/Change markup/i);
    expect(notice()).toHaveTextContent(/cannot exceed/i);
  });

  it('runs the rule checks', async () => {
    await openTab('audit');
    expect(screen.getByText(/8 of 8 passed/i)).toBeInTheDocument();
  });

  it('starts over on request', async () => {
    await openTab('compute');
    press(/Close acme-saas-api\/api/i);
    expect(notice()).toHaveTextContent(/closed/i);
    press(/Start over/i);
    expect(screen.getByRole('button', { name: /Close acme-saas-api\/api/i })).toBeInTheDocument();
  });
});
