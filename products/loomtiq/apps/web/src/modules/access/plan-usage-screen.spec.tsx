import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { PlanUsageScreen, type PlanApi, type PlanUsage } from '@loomtiq/access/ui';

function plan(overrides: Partial<PlanUsage> = {}): PlanUsage {
  return {
    product: 'loomtiq',
    planCode: 'GROWTH-50',
    state: 'active',
    validFrom: '2026-04-01',
    validTo: '2027-03-31',
    isDefault: false,
    features: ['core', 'food-ops', 'production'],
    resources: [
      { kind: 'named-user', limit: 50, inUse: 42 },
      { kind: 'site', limit: 12, inUse: 12 },
    ],
    ...overrides,
  };
}

function api(...results: Awaited<ReturnType<PlanApi['readPlan']>>[]): PlanApi {
  const readPlan = vi.fn<PlanApi['readPlan']>();
  for (const result of results) {
    readPlan.mockResolvedValueOnce(result);
  }
  return { readPlan };
}

function renderScreen(planApi: PlanApi) {
  return render(
    <UiKitProvider>
      <PlanUsageScreen api={planApi} />
    </UiKitProvider>,
  );
}

function row(name: string): HTMLElement {
  const header = screen.getByRole('rowheader', { name });
  const found = header.closest('tr');
  if (!found) {
    throw new Error(`no row for ${name}`);
  }
  return found;
}

describe('Plan and usage panel', () => {
  it('shows loading, then the plan, its dates, features and resources', async () => {
    renderScreen(api({ ok: true, data: plan() }));
    expect(screen.getByText('Loading')).toBeTruthy();
    expect(await screen.findByText('GROWTH-50')).toBeTruthy();
    expect(screen.getByText('Active')).toBeTruthy();
    expect(screen.getByText('1 Apr 2026')).toBeTruthy();
    expect(screen.getByText('31 Mar 2027')).toBeTruthy();
    const modules = screen.getByRole('list', { name: 'Modules in your plan' });
    expect(within(modules).getByText('Core MES')).toBeTruthy();
    expect(within(modules).getByText('Food operations')).toBeTruthy();
    expect(within(modules).getByText('Production orders')).toBeTruthy();
    const users = row('Named users');
    expect(within(users).getByText('50')).toBeTruthy();
    expect(within(users).getByText('42')).toBeTruthy();
    expect(within(users).queryByText('Limit reached')).toBeNull();
    expect(within(row('Sites')).getByText('Limit reached')).toBeTruthy();
  });

  it('shows an error with no figures, and Retry loads again', async () => {
    const planApi = api(
      { ok: false, failure: { code: 'AUTH-005', message: 'Missing permission.' } },
      { ok: true, data: plan() },
    );
    renderScreen(planApi);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByText('The plan could not be loaded. Code AUTH-005')).toBeTruthy();
    expect(screen.queryByText('GROWTH-50')).toBeNull();
    expect(screen.queryByRole('table')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('GROWTH-50')).toBeTruthy();
    expect(planApi.readPlan).toHaveBeenCalledTimes(2);
  });

  it('shows an error when the request itself fails', async () => {
    const readPlan = vi.fn<PlanApi['readPlan']>().mockRejectedValueOnce(new Error('offline'));
    renderScreen({ readPlan });
    expect(await screen.findByText('The plan could not be loaded.')).toBeTruthy();
  });

  it('says a resource has no limit when the limit is null', async () => {
    renderScreen(
      api({
        ok: true,
        data: plan({ resources: [{ kind: 'named-user', limit: null, inUse: 300 }] }),
      }),
    );
    await screen.findByText('Named users');
    const users = row('Named users');
    expect(within(users).getByText('No limit')).toBeTruthy();
    expect(within(users).getByText('300')).toBeTruthy();
    expect(within(users).queryByText('Limit reached')).toBeNull();
  });

  it.each([
    ['suspended', 'Suspended', 'Your plan is suspended.'],
    ['expired', 'Expired', 'Your plan has expired.'],
  ] as const)('explains a %s plan', async (state, label, lead) => {
    renderScreen(api({ ok: true, data: plan({ state }) }));
    expect(await screen.findByText(label)).toBeTruthy();
    const notice = screen.getByRole('status');
    expect(notice.textContent).toContain(lead);
    expect(notice.textContent).toContain('No new users or branches can be added');
    expect(notice.textContent).toContain('Sign-in and existing work continue');
  });

  it('shows no notice for an active plan', async () => {
    renderScreen(api({ ok: true, data: plan() }));
    await screen.findByText('GROWTH-50');
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('says when the full default plan applies', async () => {
    renderScreen(api({ ok: true, data: plan({ isDefault: true }) }));
    expect(
      await screen.findByText(
        'No plan has been set up for your organisation yet, so the full default plan applies.',
      ),
    ).toBeTruthy();
  });

  it('shows the default plan as all modules with no limits and no start date', async () => {
    renderScreen(
      api({
        ok: true,
        data: plan({
          planCode: 'default',
          isDefault: true,
          validFrom: null,
          validTo: null,
          features: [],
          resources: [
            { kind: 'named-user', limit: null, inUse: 3 },
            { kind: 'site', limit: null, inUse: 2 },
          ],
        }),
      }),
    );
    expect(await screen.findByText('All modules')).toBeTruthy();
    expect(screen.getByText('Not set')).toBeTruthy();
    expect(screen.getByText('No end date')).toBeTruthy();
    expect(screen.queryByText('None')).toBeNull();
    expect(within(row('Named users')).getByText('No limit')).toBeTruthy();
    expect(within(row('Named users')).getByText('3')).toBeTruthy();
  });

  it('says there is no end date when validTo is null', async () => {
    renderScreen(api({ ok: true, data: plan({ validTo: null }) }));
    expect(await screen.findByText('No end date')).toBeTruthy();
  });

  it('labels an unknown module and resource without showing the raw code', async () => {
    renderScreen(
      api({
        ok: true,
        data: plan({
          features: ['core', 'food-plus'],
          resources: [{ kind: 'device', limit: 5, inUse: 1 }],
        }),
      }),
    );
    const modules = await screen.findByRole('list', { name: 'Modules in your plan' });
    expect(within(modules).getByText('Another module')).toBeTruthy();
    expect(screen.getByRole('rowheader', { name: 'Another resource' })).toBeTruthy();
    expect(screen.queryByText('food-plus')).toBeNull();
    expect(screen.queryByText('device')).toBeNull();
  });

  it('says when the plan includes no modules', async () => {
    renderScreen(api({ ok: true, data: plan({ features: [] }) }));
    expect(await screen.findByText('None')).toBeTruthy();
  });

  it('draws how much of each limit is in use, and no bar where there is no limit', async () => {
    renderScreen(
      api({
        ok: true,
        data: plan({
          resources: [
            { kind: 'named-user', limit: 50, inUse: 42 },
            { kind: 'site', limit: null, inUse: 6 },
          ],
        }),
      }),
    );
    await screen.findByRole('rowheader', { name: 'Named users' });
    expect(within(row('Named users')).getByRole('img', { name: '84% used' })).toBeTruthy();
    expect(within(row('Sites')).queryByRole('img')).toBeNull();
  });
});
