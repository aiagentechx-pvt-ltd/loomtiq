import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { supplierUserErrors, type InviteSupplierUserResult } from '@loomtiq/contracts';
import type { AdminResult } from './admin-api';
import { MemoryAdminApi } from './memory-admin-api';
import { SupplierInviteDialog, type SupplierChoice } from './supplier-invite-dialog';

const suppliers: readonly SupplierChoice[] = [
  { id: '0199b2a0-7c31-7abc-8def-e00000000001', code: 'SUP-001', name: 'Supplier A' },
  { id: '0199b2a0-7c31-7abc-8def-e00000000002', code: 'SUP-002', name: 'Supplier B' },
];

/** Answers every invitation as a repeat: the password was shown before and is not stored. */
class RepeatInviteApi extends MemoryAdminApi {
  override async inviteSupplierUser(body: unknown): Promise<AdminResult<InviteSupplierUserResult>> {
    const sent = await super.inviteSupplierUser(body);
    return sent.ok ? { ok: true, ['data']: { ...sent['data'], issued: null } } : sent;
  }
}

/** Refuses every invitation at the Login ID and Role fields, as the mockup's state 4 shows. */
class RefusedInviteApi extends MemoryAdminApi {
  override inviteSupplierUser(): Promise<AdminResult<InviteSupplierUserResult>> {
    return Promise.resolve({
      ok: false,
      failure: {
        code: 'WRITE-001',
        message: 'The invitation was refused.',
        fields: [
          { field: 'loginId', message: supplierUserErrors.loginIdNeedsSupplierCode.message },
          { field: 'roleId', message: supplierUserErrors.supplierRoleTooWide.message },
        ],
      },
    });
  }
}

const meta = {
  title: 'Administration/Supplier invite',
  component: SupplierInviteDialog,
  args: {
    open: true,
    api: new MemoryAdminApi(),
    suppliers,
    canResetPassword: true,
    onClose: () => {},
  },
} satisfies Meta<typeof SupplierInviteDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing is chosen or typed yet. */
export const Empty: Story = {};

/** A supplier, login, name, role, two branches and a default branch are chosen. */
export const Filled: Story = {
  play: async ({ canvasElement }) => {
    await fillWho(pageOf(canvasElement));
  },
};

type Page = ReturnType<typeof within>;

/** The dialog is drawn outside the canvas. */
function pageOf(canvasElement: HTMLElement): Page {
  return within(canvasElement.ownerDocument.body);
}

async function fillWho(page: Page) {
  await userEvent.click(await page.findByRole('combobox', { name: 'Supplier' }));
  await userEvent.click(await page.findByTitle('SUP-001 Supplier A'));
  await userEvent.type(await page.findByRole('textbox', { name: /Login ID/ }), 'asha');
  await userEvent.type(await page.findByRole('textbox', { name: /^Name/ }), 'Asha Rao');
  await userEvent.click(await page.findByRole('combobox', { name: 'Role' }));
  await userEvent.click(await page.findByTitle('Purchase officer'));
  // The branch list stays open while several are chosen.
  await userEvent.click(
    await page.findByRole('combobox', { name: 'Branches the supplier delivers to' }),
  );
  await userEvent.click(await page.findByTitle('Riverside plant'));
  await userEvent.click(await page.findByTitle('Oakdale dyeing unit'));
  await userEvent.click(await page.findByRole('combobox', { name: 'Default branch' }));
  const options = await page.findAllByTitle('Riverside plant');
  const last = options[options.length - 1];
  if (last) {
    await userEvent.click(last);
  }
}

/** The rest of the form, then Invite. */
/** Fills the form and sends it; a given login replaces the one the supplier choice starts. */
async function sendFilledInvite(canvasElement: HTMLElement, loginId?: string) {
  const page = pageOf(canvasElement);
  await fillWho(page);
  if (loginId !== undefined) {
    const login = await page.findByRole('textbox', { name: /Login ID/ });
    await userEvent.clear(login);
    await userEvent.type(login, loginId);
  }
  await userEvent.click(await page.findByRole('combobox', { name: 'How identity was checked' }));
  await userEvent.click(await page.findByTitle('Video call'));
  await userEvent.type(await page.findByRole('textbox', { name: /^Checked by/ }), 'Ravi');
  await userEvent.click(await page.findByRole('button', { name: 'Invite' }));
}

/** The invitation went through: the temporary password shows once, with one Close. */
export const Issued: Story = {
  play: async ({ canvasElement }) => {
    await sendFilledInvite(canvasElement);
  },
};

/** The same command again: the password was shown before and cannot be shown again. */
export const Repeat: Story = {
  args: { api: new RepeatInviteApi() },
  play: async ({ canvasElement }) => {
    await sendFilledInvite(canvasElement);
  },
};

/** The same repeat for a person who may not reset a password. */
export const RepeatWithoutRight: Story = {
  ...Repeat,
  args: { ...Repeat.args, canResetPassword: false },
};

/** The identity check that is asked before a new password is issued. */
export const ResetCheck: Story = {
  args: Repeat.args,
  play: async ({ canvasElement }) => {
    await sendFilledInvite(canvasElement);
    await userEvent.click(
      await pageOf(canvasElement).findByRole('button', { name: 'Reset password' }),
    );
  },
};

/** The server refused the login and the role: each refusal sits at its own field. */
export const Refused: Story = {
  args: { api: new RefusedInviteApi() },
  play: async ({ canvasElement }) => {
    // The mockup's refused login has no supplier code in front of it.
    await sendFilledInvite(canvasElement, 'asha');
  },
};
