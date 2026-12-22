import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import type { WorklistPage, WorklistRow } from '@loomtiq/contracts';
import { MemoryInspectionApi } from './memory-inspection-api';
import { MemoryQualityReadApi } from './memory-quality-read-api';
import { InspectorWorklist } from './inspector-worklist';
import { inspectionPlacesSample, qualitySample } from './quality-sample';

/** Every column read fails. */
class FailedWorklistApi extends MemoryQualityReadApi {
  override worklist(): Promise<WorklistPage> {
    return Promise.reject(new Error('The read failed.'));
  }
}

const SAMPLE_UNITS_TOTAL = 12;

/** In progress requests report how many units are inspected, as the server does once a run has started. */
function withInspectionProgress(row: WorklistRow, position: number): WorklistRow {
  if (row.state !== 'in_progress') {
    return row;
  }
  return {
    ...row,
    inspection: { unitsFinished: position % SAMPLE_UNITS_TOTAL, unitsTotal: SAMPLE_UNITS_TOTAL },
  };
}

const meta = {
  title: 'Quality/Inspector worklist',
  component: InspectorWorklist,
  args: {
    api: new MemoryQualityReadApi(),
    onOpenRequest: () => undefined,
    canMove: true,
    inspectionPlaces: inspectionPlacesSample.map((place) => ({
      value: place.locationId,
      label: `${place.code} ${place.name}`,
    })),
  },
} satisfies Meta<typeof InspectorWorklist>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Fifty-five sample requests spread over the columns, each card with its lot, supplier and due date. */
export const Ready: Story = {};

/** The user may decide: Ready cards add Decide, Awaiting decision cards lead with it. */
export const CanDecide: Story = {
  args: { canDecide: true },
};

/** The user may inspect: Ready cards lead with Start, In progress cards show progress and Continue. */
export const CanInspect: Story = {
  args: {
    api: new MemoryQualityReadApi(qualitySample.map(withInspectionProgress)),
    canInspect: true,
    canDecide: true,
    inspectionApi: new MemoryInspectionApi(),
    onOpenInspection: () => undefined,
  },
};

/** Cards of a request that has no supplier or deadline: those lines are left out, never a dash. */
export const BareCards: Story = {
  args: {
    api: new MemoryQualityReadApi(
      qualitySample.map((row) => ({ ...row, supplier: null, dueDate: null, isOverdue: false })),
    ),
  },
};

/** My work: requests are not assigned to inspectors yet, so it shows a message and reads nothing. */
export const MyWork: Story = {
  play: async ({ canvasElement }) => {
    await userEvent.click(await within(canvasElement).findByText('My work'));
  },
};

/** No inspection request is waiting. */
export const Empty: Story = {
  args: { api: new MemoryQualityReadApi([]) },
};

/** The reads failed; each column offers Try again. */
export const Failed: Story = {
  args: { api: new FailedWorklistApi() },
};
