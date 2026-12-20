import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import { MemoryAdminApi } from './memory-admin-api';
import { SupplierInviteDialog, type SupplierChoice } from './supplier-invite-dialog';

const suppliers: readonly SupplierChoice[] = [
  { id: '0199b2a0-7c31-7abc-8def-e00000000001', code: 'SUP-001', name: 'Supplier A' },
  { id: '0199b2a0-7c31-7abc-8def-e00000000002', code: 'SUP-002', name: 'Supplier B' },
];

const meta = {
  title: 'Administration/Supplier invite',
  component: SupplierInviteDialog,
  args: { open: true, api: new MemoryAdminApi(), suppliers, onClose: () => {} },
} satisfies Meta<typeof SupplierInviteDialog>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Nothing is chosen or typed yet. */
export const Empty: Story = {};

/** A supplier, login, name, role, two branches and a default branch are chosen. */
export const Filled: Story = {
  play: async ({ canvasElement }) => {
    // The dialog is drawn outside the canvas.
    const page = within(canvasElement.ownerDocument.body);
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
  },
};
