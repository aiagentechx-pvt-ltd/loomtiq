import type { Meta, StoryObj } from '@storybook/react-vite';
import type {
  AllocationBoardPage,
  AllocationBoardQuery,
  NearlyFullPlaces,
  StockSummary,
} from '@loomtiq/contracts';
import { MemoryInventoryReadApi } from './memory-inventory-read-api';
import { MemoryMaterialRequestApi } from './memory-material-request-api';
import { MemoryStockCountApi } from './memory-stock-count-api';
import { StorekeeperHome } from './storekeeper-home';

/** Answers the stock summary with the given one, so a story can show a state the sample has not. */
class FixedSummaryApi extends MemoryInventoryReadApi {
  constructor(private readonly summary: StockSummary) {
    super();
  }

  override stockSummary(): Promise<StockSummary> {
    return Promise.resolve(this.summary);
  }
}

/** The sample board with stock held for its first line, so the list has a pick to start. */
class HeldStockRequestApi extends MemoryMaterialRequestApi {
  override async board(query: AllocationBoardQuery): Promise<AllocationBoardPage> {
    const page = await super.board(query);
    return {
      ...page,
      rows: page.rows.map((row, index) => (index === 0 ? { ...row, allocated: row.need } : row)),
    };
  }
}

/** The sample with four places that fill up, three of them named. */
class FillingUpApi extends MemoryInventoryReadApi {
  override nearlyFullPlaces(): Promise<NearlyFullPlaces> {
    const places = ['A-01', 'A-02', 'B-01', 'B-04'].map((code, index) => ({
      id: `0199b2a0-7c31-7abc-8def-33000000000${index}`,
      code,
      path: `Main warehouse/${code}`,
      used: 20 - index,
      capacityUnits: 20,
    }));
    return Promise.resolve({ nearlyFullPercent: 85, placeCount: places.length, places });
  }
}

const meta = {
  title: 'Inventory/Storekeeper home',
  component: StorekeeperHome,
  args: { api: new MemoryInventoryReadApi(), onOpenState: () => {} },
} satisfies Meta<typeof StorekeeperHome>;
export default meta;
type Story = StoryObj<typeof meta>;

/** The Store stock by state card beside the task list, greeting a named person; the card links to the stock explorer. */
export const Ready: Story = {
  args: { personName: 'Sam Lee', onOpenStock: () => {} },
};

/** The scan box is on: LOT-1 opens a lot, an unknown code shows a message under the box. */
export const Scanning: Story = {
  args: { personName: 'Sam Lee', onOpenScanned: () => {} },
};

/** The branch holds no stock yet. */
export const Empty: Story = {
  args: { api: new FixedSummaryApi({ rows: [] }) },
};

/** Stock held in two units: each unit gets its own meter and the states are never added across units. */
export const TwoUnits: Story = {
  args: {
    api: new FixedSummaryApi({
      rows: [
        { stateKey: 'available', quantity: { value: '3.75', unit: 'MTR' }, stockLineCount: 1 },
        { stateKey: 'available', quantity: { value: '1200', unit: 'PCS' }, stockLineCount: 1 },
        {
          stateKey: 'quality_pending',
          quantity: { value: '1.25', unit: 'MTR' },
          stockLineCount: 1,
        },
        { stateKey: 'quality_pending', quantity: { value: '300', unit: 'PCS' }, stockLineCount: 1 },
      ],
    }),
  },
};

/** The four task tiles and the Next up list with their reads and actions; the board and the counts come from the samples. */
export const WithWork: Story = {
  args: {
    personName: 'Sam Lee',
    requests: new HeldStockRequestApi(),
    counts: new MemoryStockCountApi(),
    onOpenPutAway: () => {},
    onOpenAllocation: () => {},
    onStartPick: () => {},
    onOpenCount: () => {},
    onOpenCounts: () => {},
  },
};

/** The person may not read requests or counts: those tiles show a dash and name the access they need. */
export const NoAccess: Story = {
  args: { personName: 'Sam Lee', onOpenPutAway: () => {} },
};

/** Pallets on quality hold and a count in review, each with its action, and places that fill up. */
export const WatchOut: Story = {
  args: {
    api: new FillingUpApi(),
    personName: 'Sam Lee',
    counts: new MemoryStockCountApi(),
    onOpenPutAway: () => {},
    onOpenCounts: () => {},
  },
};
