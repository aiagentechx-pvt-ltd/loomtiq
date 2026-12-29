import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryProductionApi } from './memory-production-api';
import { NewOrderScreen } from './new-order-screen';
import { OrderListScreen } from './order-list-screen';
import { OrderScreen } from './order-screen';
import { productionOrderSampleIds, sampleOrders, samplePlaces } from './production-order-sample';
import { sampleItems, sampleRecipes, sampleUnits } from './production-sample';

const api = new MemoryProductionApi(sampleRecipes, sampleOrders);
const grants = [
  { module: 'production', menu: 'order', actions: ['view', 'save', 'edit', 'approve', 'cancel'] },
  { module: 'production', menu: 'recipe', actions: ['view'] },
  { module: 'production', menu: 'dispensing', actions: ['save', 'approve'] },
  { module: 'inventory', menu: 'reversal', actions: ['save'] },
  { module: 'inventory', menu: 'material-request', actions: ['cancel'] },
];
const writing = {
  findItems: () => Promise.resolve(sampleItems),
  loadUnits: () => Promise.resolve(sampleUnits),
  findPlaces: () => Promise.resolve(samplePlaces),
};

const meta = {
  title: 'Production/Orders',
  component: OrderListScreen,
  args: { api, grants, onOpen: () => undefined, onNew: () => undefined },
} satisfies Meta<typeof OrderListScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Each order with its status in words. */
export const List: Story = {};

/** Nobody has drafted an order yet. */
export const Empty: Story = { args: { api: new MemoryProductionApi() } };

/** A new order: only published recipe versions are offered. */
export const NewOrder: Story = {
  render: () => (
    <NewOrderScreen
      {...writing}
      api={api}
      grants={grants}
      listHref="/production/orders"
      onNavigate={() => undefined}
      onSaved={() => undefined}
    />
  ),
};

/** A draft with the preview of its scaled materials. */
export const Draft: Story = {
  render: () => (
    <OrderScreen
      api={api}
      grants={grants}
      writing={writing}
      orderId={productionOrderSampleIds.draft}
      listHref="/production/orders"
      onCrumb={() => undefined}
    />
  ),
};

/** What was dispensed and reported so far, with a deviation, an extra line and a loss. */
export const InProgress: Story = {
  render: () => (
    <OrderScreen
      api={api}
      grants={grants}
      writing={writing}
      orderId={productionOrderSampleIds.inProgress}
      listHref="/production/orders"
      onCrumb={() => undefined}
    />
  ),
};
