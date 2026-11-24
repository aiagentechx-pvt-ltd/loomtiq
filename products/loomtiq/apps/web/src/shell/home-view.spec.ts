import type { WorkingContext } from '@loomtiq/contracts';
import type { MenuResponse } from '../session/menu';
import { homeGreeting } from './home-view';

function menu(overrides: Partial<MenuResponse> = {}): MenuResponse {
  return {
    user: { id: 'user-1', loginId: 'EMP-0001', displayName: 'Priya Nair', tenantId: 'tenant-1' },
    activeBranchId: 'branch-a',
    assignment: { level: 'branch', branchId: 'branch-a' },
    branches: ['branch-a', 'branch-b'],
    menus: [],
    accessExpiresAt: null,
    organisationName: 'Northwind',
    branchLabels: [
      { id: 'branch-a', code: 'RIV', name: 'Riverside plant', companyName: 'Northwind Foods' },
      { id: 'branch-b', code: 'HIL', name: 'Hillside plant', companyName: 'Northwind Glass' },
    ],
    ...overrides,
  };
}

function context(overrides: Partial<WorkingContext> = {}): WorkingContext {
  return {
    company: { id: 'company-1', code: 'NWF', name: 'Northwind Foods' },
    division: { id: 'division-1', code: 'PRC', name: 'Processing' },
    branch: { id: 'branch-a', code: 'RIV', name: 'Riverside plant' },
    financialYear: {
      id: 'fy-1',
      label: 'FY 2026-27',
      startsOn: '2026-04-01',
      endsOn: '2027-03-31',
      state: 'open',
    },
    employee: { code: '104382', name: 'Priya Nair' },
    lastSignInAt: '2026-11-17T12:34:00.000Z',
    ...overrides,
  };
}

describe('greeting', () => {
  it('greets from the working context', () => {
    expect(homeGreeting(menu(), context())).toEqual({
      name: 'Priya Nair',
      code: '104382',
      division: 'Processing',
      lastSignInAt: '2026-11-17T12:34:00.000Z',
    });
  });

  it('passes a first sign-in on as null, and no division as absent', () => {
    expect(homeGreeting(menu(), context({ lastSignInAt: null, division: null }))).toEqual({
      name: 'Priya Nair',
      code: '104382',
      lastSignInAt: null,
    });
  });

  it('falls back to the menu, saying nothing about sign-in, when the context is not read', () => {
    expect(homeGreeting(menu())).toEqual({ name: 'Priya Nair', code: 'EMP-0001' });
    expect(
      homeGreeting(menu({ user: { id: 'user-1', loginId: 'EMP-0001', tenantId: 't' } })),
    ).toEqual({ name: 'EMP-0001', code: 'EMP-0001' });
  });
});
