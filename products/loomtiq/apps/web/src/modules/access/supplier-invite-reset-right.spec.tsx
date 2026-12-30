import { render, screen } from '@testing-library/react';
import { UiKitProvider } from '@loomtiq/ui/shell';
import SupplierInvitePage from './supplier-invite-page';

const session = vi.hoisted(() => ({ menu: {} }));

vi.mock('../../session/session', () => ({ useSession: () => session }));

// The dialog's own specs cover the button; this one covers what the page tells the dialog.
vi.mock('@loomtiq/access/ui', async () => ({
  ...(await vi.importActual<typeof import('@loomtiq/access/ui')>('@loomtiq/access/ui')),
  SupplierInviteDialog: ({ canResetPassword }: { canResetPassword: boolean }) => (
    <p>{canResetPassword ? 'reset on' : 'reset off'}</p>
  ),
}));

const MAY_EDIT_USERS = [{ module: 'access', menu: 'users', actions: ['view', 'edit'] }];
const CORPORATE = { level: 'corporate' };

function renderPageFor(menu: typeof session.menu) {
  session.menu = menu;
  render(
    <UiKitProvider timeZone="Asia/Kolkata">
      <SupplierInvitePage />
    </UiKitProvider>,
  );
}

describe('#1818 the right to reset a password on the supplier invite page', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Response.json({ ['data']: { rows: [] } })),
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('#1818 TC2 a corporate user who may edit users can reset the password', async () => {
    renderPageFor({ menus: MAY_EDIT_USERS, assignment: CORPORATE });
    expect(await screen.findByText('reset on')).toBeVisible();
  });

  it('#1818 TC2 a branch user who may edit users cannot', async () => {
    renderPageFor({
      menus: MAY_EDIT_USERS,
      assignment: { level: 'branch', branchId: 'branch-a' },
    });
    expect(await screen.findByText('reset off')).toBeVisible();
  });

  it('#1818 TC2 a corporate user who may not edit users cannot', async () => {
    renderPageFor({ menus: [], assignment: CORPORATE });
    expect(await screen.findByText('reset off')).toBeVisible();
  });
});
