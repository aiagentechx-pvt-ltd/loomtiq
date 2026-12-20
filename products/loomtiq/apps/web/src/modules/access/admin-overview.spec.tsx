import { fireEvent, render, screen, within } from '@testing-library/react';
import { vi } from 'vitest';
import type { PolicyView, RoleData } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import {
  AdminOverview,
  type AdminOverviewProps,
  type PlanApi,
  type PlanUsage,
  type PolicyApi,
} from '@loomtiq/access/ui';

const ALL = ['users', 'roles', 'policy', 'plan'].map((menu) => ({
  module: 'access',
  menu,
  actions: ['view'],
}));

function role(name: string, userCount: number): RoleData {
  return {
    id: `0199b2a0-7c31-7abc-8def-${String(userCount).padStart(12, '0')}`,
    code: name.toLowerCase(),
    name,
    active: true,
    version: 1,
    updatedAt: '2026-11-12T04:35:00.000Z',
    permissionKeys: [],
    userCount,
  };
}

const ROLES = [
  role('Viewer', 1),
  role('Stores clerk', 11),
  role('Branch accountant', 8),
  role('Purchase officer', 6),
  role('Plant supervisor', 5),
  role('Finance controller', 2),
];

const PLAN: PlanUsage = {
  product: 'loomtiq',
  planCode: 'LQ-GROWTH',
  state: 'active',
  validFrom: '2026-04-01',
  validTo: '2027-03-31',
  isDefault: false,
  features: ['core', 'food-ops'],
  resources: [
    { kind: 'named-user', limit: 50, inUse: 38 },
    { kind: 'site', limit: 10, inUse: 10 },
  ],
};

const POLICY: PolicyView = {
  application: null,
  version: 1,
  values: {
    idleMinutes: { value: 5, source: 'default' },
    'password.minLength': { value: 8, source: 'customer' },
    'throttle.attempts': { value: 5, source: 'default' },
    'mfa.requiredForPrivileged': { value: false, source: 'default' },
  },
};

function apis(overrides: { policyFails?: boolean } = {}) {
  const admin: AdminOverviewProps['admin'] = {
    listUsers: vi.fn(async () => ({
      ok: true as const,
      data: { rows: [], total: 35, activeCount: 35, inactiveCount: 3 },
    })),
    listRoles: vi.fn(async () => ({
      ok: true as const,
      data: { rows: ROLES, total: ROLES.length, activeCount: ROLES.length, inactiveCount: 1 },
    })),
  };
  const plan: PlanApi = { readPlan: vi.fn(async () => ({ ok: true as const, data: PLAN })) };
  const readPolicy = vi.fn<PolicyApi['readPolicy']>();
  if (overrides.policyFails) {
    readPolicy
      .mockResolvedValueOnce({ ok: false, failure: { code: 'NET-001', message: 'Offline.' } })
      .mockResolvedValue({ ok: true, data: POLICY });
  } else {
    readPolicy.mockResolvedValue({ ok: true, data: POLICY });
  }
  const policy: PolicyApi = {
    readPolicy,
    savePolicy: vi.fn(),
    listApplications: vi.fn(async () => ({ ok: true as const, data: [] })),
  };
  return { admin, plan, policy };
}

function renderOverview(
  props: Partial<AdminOverviewProps> & Pick<AdminOverviewProps, 'admin' | 'plan' | 'policy'>,
) {
  const onOpen = vi.fn();
  render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <AdminOverview grants={ALL} onOpen={onOpen} {...props} />
    </UiKitProvider>,
  );
  return onOpen;
}

describe('Administration overview', () => {
  it('shows each figure and summary from the screens behind it', async () => {
    renderOverview(apis());
    const users = await screen.findByRole('region', { name: 'Users' });
    expect(await within(users).findByText('35')).toBeTruthy();
    expect(within(users).getByText('3 inactive')).toBeTruthy();
    const named = screen.getByRole('region', { name: 'Named users' });
    expect(await within(named).findByText('38 / 50')).toBeTruthy();
    expect(within(named).getByText('12 left')).toBeTruthy();
    expect(within(named).getByRole('img', { name: '76% used' })).toBeTruthy();
    expect(
      within(screen.getByRole('region', { name: 'Sites' })).getByText('Limit reached'),
    ).toBeTruthy();
    const security = screen.getByRole('region', { name: 'Security settings' });
    expect(await within(security).findByText('5 minutes')).toBeTruthy();
    expect(within(security).getByText('8 characters')).toBeTruthy();
    expect(within(security).getByText('Two-step sign-in is not built yet')).toBeTruthy();
    expect(within(security).queryByText('Off')).toBeNull();
    const plan = screen.getByRole('region', { name: 'Plan and usage' });
    expect(within(plan).getByText('LQ-GROWTH')).toBeTruthy();
    expect(within(plan).getByText('Core MES, Food operations')).toBeTruthy();
  });

  it('lists the five roles with the most people, most first', async () => {
    renderOverview(apis());
    const card = (await screen.findAllByRole('region', { name: 'Roles' })).find((region) =>
      region.querySelector('ul'),
    );
    if (!card) {
      throw new Error('no roles card');
    }
    const names = within(card)
      .getAllByRole('listitem')
      .map((item) => item.firstChild?.textContent);
    expect(names).toEqual([
      'Stores clerk',
      'Branch accountant',
      'Purchase officer',
      'Plant supervisor',
      'Finance controller',
    ]);
    expect(within(card).getByText('11 users')).toBeTruthy();
  });

  it('shows only the blocks the user may open, and reads nothing else', async () => {
    const used = apis();
    renderOverview({ ...used, grants: [{ module: 'access', menu: 'plan', actions: ['view'] }] });
    expect(await screen.findByRole('region', { name: 'Named users' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Users' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Roles' })).toBeNull();
    expect(screen.queryByRole('region', { name: 'Security settings' })).toBeNull();
    expect(used.admin.listUsers).not.toHaveBeenCalled();
    expect(used.admin.listRoles).not.toHaveBeenCalled();
    expect(used.policy.readPolicy).not.toHaveBeenCalled();
  });

  it('keeps the other blocks when one read fails, and tries that one again', async () => {
    renderOverview(apis({ policyFails: true }));
    const security = await screen.findByRole('region', { name: 'Security settings' });
    expect(await within(security).findByText('Did not load')).toBeTruthy();
    expect(await screen.findByText('LQ-GROWTH')).toBeTruthy();
    fireEvent.click(within(security).getByRole('button', { name: 'Try again' }));
    expect(await within(security).findByText('5 minutes')).toBeTruthy();
  });

  it('opens a screen from its card', async () => {
    const onOpen = renderOverview(apis());
    fireEvent.click(await screen.findByRole('button', { name: 'Open Plan and usage' }));
    expect(onOpen).toHaveBeenCalledWith('plan');
  });
});
