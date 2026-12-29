import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import type { InboundBoardPage } from '@loomtiq/contracts';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import { receivingSamplePeople } from './purchasing-receiving-sample';
import { MemoryPurchasingReadApi } from './memory-purchasing-read-api';
import { InboundBoard } from './inbound-board';
import { purchasingSample, stoppedAtGateSample } from './purchasing-sample';

/** The board read fails; the summary tiles still answer. */
class FailedBoardApi extends MemoryPurchasingReadApi {
  override inboundBoard(): Promise<InboundBoardPage> {
    return Promise.reject(new Error('The read failed.'));
  }
}

const doNothing = () => undefined;
const vehiclesOnSite = () => Promise.resolve(3);
const awaitingPutAway = () => Promise.resolve(128);

const meta = {
  title: 'Purchasing/Inbound board',
  component: InboundBoard,
  args: {
    api: new MemoryPurchasingReadApi(),
    onOpenRow: doNothing,
    onGateIn: doNothing,
    onPrintLabels: doNothing,
    onOpenGatePass: doNothing,
    vehiclesOnSite,
    awaitingPutAway,
    onOpenGate: doNothing,
    onOpenPutAway: doNothing,
  },
} satisfies Meta<typeof InboundBoard>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Seventy-five sample deliveries: the summary tiles, the Active tab and Load more. */
export const Ready: Story = {};

/** The stage cell says that a vehicle is held at the gate or was turned away, why and when. */
export const StoppedAtTheGate: Story = {
  args: { api: new MemoryPurchasingReadApi(stoppedAtGateSample) },
};

/** Part received: what is still expected and since when, with "Receive the rest" and "Close the rest". */
export const PartReceived: Story = {
  args: {
    api: new MemoryPurchasingReadApi(
      purchasingSample.filter(({ stage }) => stage === 'part_received'),
    ),
    onReceiveRest: doNothing,
    onCloseRest: doNothing,
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: /^Row actions / }));
  },
};

/** Nothing is expected yet. */
export const Empty: Story = {
  args: { api: new MemoryPurchasingReadApi([]) },
};

/** The read failed; Try again loads it again. */
export const Failed: Story = {
  args: { api: new FailedBoardApi() },
};

/** A search for one expected receipt number narrows the board to that delivery. */
export const Filtered: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByRole('textbox', { name: /^Search/ }), 'ER-0008');
  },
};

/** In transit has no data yet: the board asks for nothing and says tracking is not set up. */
export const InTransit: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('tab', { name: 'In transit' }));
  },
};

/** A search that nothing matches offers Clear filters. */
export const FilteredNoMatch: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(await canvas.findByRole('textbox', { name: /^Search/ }), 'NOT-A-NUMBER');
  },
};

/** The gate and put-away tiles have no source: they say "Not connected yet" and do not open anything. */
export const TilesNotConnected: Story = {
  args: {
    vehiclesOnSite: undefined,
    awaitingPutAway: undefined,
    onOpenGate: undefined,
    onOpenPutAway: undefined,
  },
};

/** The gate source fails: only the At gate tile says it could not be loaded. */
export const GateTileFailed: Story = {
  args: { vehiclesOnSite: () => Promise.reject(new Error('The gate read failed.')) },
};

/** A system is connected: the Posting issues tile counts what failed and what waits. */
export const PostingIssues: Story = {
  args: {
    postings: { kind: 'ready', backlog: { failed: 3, pending: 5 } },
    onOpenPostings: doNothing,
  },
};

/** The figures of the connected system could not be read: a press on the tile tries again. */
export const PostingsFailedToLoad: Story = {
  args: { postings: { kind: 'failed', onRetry: doNothing } },
};

const uploadApi = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
/** With a packing list API the header offers Upload packing list (Excel) beside + New ASN. */
export const WithUpload: Story = {
  args: { api: uploadApi, packingListApi: uploadApi, onNewExpectedReceipt: doNothing },
};
