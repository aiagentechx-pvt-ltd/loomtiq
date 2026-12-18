import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { UserData } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { UserScreen, type BadgePinApi, type UserAdminApi } from '@loomtiq/access/ui';
import { floorPanelFor, mayIssueFloorSecrets } from './users-page';

vi.mock('../../../../../../../platform/ui/src/grid/data-grid', () => ({
  DataGrid: () => <div />,
}));

const USER_ID = '0191a0a0-0000-7000-8000-0000000000a1';
const USERS = { module: 'access', menu: 'users', actions: ['view', 'save', 'edit'] };
const BADGE_SAVE = { module: 'access', menu: 'badges', actions: ['view', 'save'] };
const PIN_SAVE = { module: 'access', menu: 'pins', actions: ['save'] };

const person: UserData = {
  id: USER_ID,
  employeeCode: 'EMP-0001',
  email: 'asha@example.com',
  displayName: 'Asha Rao',
  active: true,
  version: 1,
  updatedAt: '2026-10-26T03:44:00.000Z',
  userClass: 'CO',
  defaultBranchId: null,
  accessState: 'active',
  lastSignInAt: null,
  employee: null,
  assignments: [],
};

const emptyPage = {
  ok: true as const,
  ['data']: { rows: [], total: 0, activeCount: 0, inactiveCount: 0 },
};
const refused = { ok: false as const, failure: { code: 'WRITE-001', message: 'Not used here.' } };

const adminApi: UserAdminApi = {
  listUsers: vi.fn(async () => emptyPage),
  getUser: vi.fn(async () => ({ ok: true as const, ['data']: person })),
  listRoles: vi.fn(async () => emptyPage),
  listPlaces: vi.fn(async () => ({ ok: true as const, ['data']: [] })),
  createUser: vi.fn(async () => refused),
  resetPassword: vi.fn(async () => refused),
  inviteSupplierUser: vi.fn(async () => refused),
  updateUser: vi.fn(async () => refused),
  deactivateUser: vi.fn(async () => refused),
  reactivateUser: vi.fn(async () => refused),
};

const floorApi: BadgePinApi = {
  readFloorState: vi.fn(async () => ({
    ok: true as const,
    ['data']: { badge: null, pin: 'none' as const },
  })),
  issueBadge: vi.fn(async () => refused),
  revokeBadge: vi.fn(async () => refused),
  issuePin: vi.fn(async () => refused),
};

function renderDrawer(grants: (typeof USERS)[], edit: string) {
  return render(
    <UiKitProvider>
      <UserScreen
        api={adminApi}
        grants={grants}
        edit={edit}
        onEdit={() => undefined}
        personExtra={floorPanelFor(grants, floorApi)}
      />
    </UiKitProvider>,
  );
}

describe('WEB-W01 badge and PIN panel in the user drawer', () => {
  afterEach(cleanup);

  it('WEB-W01 TC2 shows the panel in the open person drawer for a user who holds access.badges.save', async () => {
    renderDrawer([USERS, BADGE_SAVE], USER_ID);
    expect(await screen.findByRole('heading', { name: 'ID badges' })).toBeTruthy();
    expect(floorApi.readFloorState).toHaveBeenCalledWith(USER_ID);
  });

  it('WEB-W01 TC2 leaves the panel out for a user who may not issue a badge or a PIN', async () => {
    renderDrawer([USERS], USER_ID);
    expect(await screen.findByText('Asha Rao')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'ID badges' })).toBeNull();
    expect(mayIssueFloorSecrets([USERS])).toBe(false);
    expect(mayIssueFloorSecrets([PIN_SAVE])).toBe(true);
  });

  it('#660 TC3 shows the supplier note in the drawer of a supplier user', async () => {
    vi.mocked(adminApi.getUser).mockResolvedValueOnce({
      ok: true as const,
      ['data']: { ...person, userKind: 'supplier' as const },
    });
    renderDrawer([USERS, BADGE_SAVE], USER_ID);
    expect(await screen.findByText(/Supplier users sign in on the supplier portal/)).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'ID badges' })).toBeNull();
  });

  it('WEB-W01 TC2 leaves the panel out of the new person drawer', async () => {
    renderDrawer([USERS, BADGE_SAVE], 'new');
    expect(await screen.findByRole('dialog')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'ID badges' })).toBeNull();
  });
});
