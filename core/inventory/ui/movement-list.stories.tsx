import type { Meta, StoryObj } from '@storybook/react-vite';
import type { MovementPage } from '@loomtiq/contracts';
import { MemoryInventoryReadApi } from './memory-inventory-read-api';
import { MovementList } from './movement-list';

/** Resolves to the given answer for every read, so a story can show a state the sample has not. */
class FixedMovementListApi extends MemoryInventoryReadApi {
  constructor(private readonly answer: () => Promise<MovementPage>) {
    super();
  }

  override movements(): Promise<MovementPage> {
    return this.answer();
  }
}

const meta = {
  title: 'Inventory/Movement list',
  component: MovementList,
  args: {
    api: new MemoryInventoryReadApi(),
    movementHref: (movementId: string) => `/inventory/movement/${movementId}`,
  },
} satisfies Meta<typeof MovementList>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Three posted movements, newest first: a reversal, a transfer and a receipt with a document. */
export const Ready: Story = {};

/** No movement has been posted yet. */
export const Empty: Story = {
  args: { api: new FixedMovementListApi(() => Promise.resolve({ rows: [], nextPageToken: null })) },
};

/** The read failed; Try again loads it again. */
export const Failed: Story = {
  args: { api: new FixedMovementListApi(() => Promise.reject(new Error('The read failed.'))) },
};

/** The read has not answered yet. */
export const Loading: Story = {
  args: { api: new FixedMovementListApi(() => new Promise<never>(() => undefined)) },
};

/** The list with the actions that start a transfer or a return, and the type and date filters. */
export const WithActions: Story = {
  args: {
    actions: {
      commands: {
        transfer: () => Promise.reject(new Error('The story posts no transfer.')),
        changeStatus: () => Promise.reject(new Error('The story changes no status.')),
        returnFromProduction: () => Promise.reject(new Error('The story posts no return.')),
      },
      unitCommands: {
        transferUnits: () => Promise.reject(new Error('The story moves no unit.')),
        changeUnitStatus: () => Promise.reject(new Error('The story changes no unit.')),
        returnUnitsFromProduction: () => Promise.reject(new Error('The story returns no unit.')),
      },
      findPlaces: () => Promise.resolve({ rows: [], nextPageToken: null }),
      findReturnPlaces: () => Promise.resolve({ rows: [], nextPageToken: null }),
      canTransfer: true,
      canReturn: true,
      onOpenCounts: () => undefined,
      onFilterChange: () => undefined,
    },
  },
};
