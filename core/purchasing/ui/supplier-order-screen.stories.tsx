import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemorySupplierPortalApi } from './memory-supplier-portal-api';
import { SupplierOrderScreen } from './supplier-order-screen';
import { supplierPortalSampleIds } from './supplier-portal-sample';

const meta = {
  title: 'Purchasing/Supplier order',
  component: SupplierOrderScreen,
  args: {
    api: new MemorySupplierPortalApi(),
    purchaseOrderId: supplierPortalSampleIds.orderPartlyReceived,
    branchNames: { [supplierPortalSampleIds.branch]: 'Branch Alpha' },
    homeHref: '#',
    onBack: () => undefined,
  },
} satisfies Meta<typeof SupplierOrderScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Lines not received, partly received, fully received and closed by the buyer. */
export const Lines: Story = {};

/** An address that names no confirmed order of the supplier. */
export const NotFound: Story = {
  args: { purchaseOrderId: supplierPortalSampleIds.shipmentDraft },
};
