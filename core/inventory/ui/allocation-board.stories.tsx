import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import type { AllocationBoardPage } from '@loomtiq/contracts';
import { AllocationBoard } from './allocation-board';
import { MemoryMaterialRequestApi } from './memory-material-request-api';

/** Answers the board with no rows, so a story can show a state the sample has not. */
class EmptyBoardApi extends MemoryMaterialRequestApi {
  override board(): Promise<AllocationBoardPage> {
    return Promise.resolve({ rows: [], nextPageToken: null });
  }
}

const meta = {
  title: 'Inventory/Allocation board',
  component: AllocationBoard,
  args: {
    api: new MemoryMaterialRequestApi(),
    issueHref: (materialRequestId: string) => `/inventory/issue/${materialRequestId}`,
    canAllocate: true,
    canRelease: true,
  },
} satisfies Meta<typeof AllocationBoard>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Open request lines for the next seven days, with the tiles that count how stock covers them. */
export const Ready: Story = {};

/** Allocate is chosen on a line stock can cover: the dialog shows what will be held and from where. */
export const AllocateDialogOpen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const [firstAllocate] = await canvas.findAllByRole('button', { name: /^Allocate \d/ });
    if (firstAllocate === undefined) {
      throw new Error('The board shows no line that stock can cover.');
    }
    await userEvent.click(firstAllocate);
  },
};

/** A line is ticked: its row is marked selected and Auto-allocate selected acts on it. */
export const RowTicked: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const [firstTick] = await canvas.findAllByRole('checkbox');
    if (firstTick === undefined) {
      throw new Error('The board shows no line that can be ticked.');
    }
    await userEvent.click(firstTick);
  },
};

/** No request line is open in the window. */
export const Empty: Story = {
  args: { api: new EmptyBoardApi() },
};

/** Without the allocation right the window select shows, and Auto-allocate and the Pick column do not. */
export const WithoutAllocateRight: Story = {
  args: { canAllocate: false },
};
