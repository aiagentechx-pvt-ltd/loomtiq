import type { Meta, StoryObj } from '@storybook/react-vite';
import { userEvent, within } from 'storybook/test';
import type { WorklistPage, WorklistRow } from '@loomtiq/contracts';
import { inspectionSetupSample } from './inspection-sample';
import { MemoryInspectionApi } from './memory-inspection-api';
import { MemoryQualityReadApi } from './memory-quality-read-api';
import { InspectorWorklist } from './inspector-worklist';
import { sampledRunSample } from './quality-decision-sample';
import { inspectionPlacesSample, qualitySample } from './quality-sample';

/** Every column read fails. */
class FailedWorklistApi extends MemoryQualityReadApi {
  override worklist(): Promise<WorklistPage> {
    return Promise.reject(new Error('The read failed.'));
  }
}

/** The board loads; the figures above it do not. */
class FailedSummaryApi extends MemoryQualityReadApi {
  override worklistSummary() {
    return Promise.reject(new Error('The figures failed.'));
  }
}

const SAMPLE_UNITS_TOTAL = 12;

/** The standards of `MemoryInspectionApi`, which the started requests alternate between. */
const sampleStandards = inspectionSetupSample.standards.map(({ code, label }) => ({ code, label }));

/**
 * In progress requests report how many units are inspected and which standard they use, as the
 * server does once a run has started.
 */
function withInspectionProgress(row: WorklistRow, position: number): WorklistRow {
  if (row.state !== 'in_progress') {
    return row;
  }
  const inspectionStandard = sampleStandards[position % sampleStandards.length];
  return {
    ...row,
    inspection: { unitsFinished: position % SAMPLE_UNITS_TOTAL, unitsTotal: SAMPLE_UNITS_TOTAL },
    ...(inspectionStandard === undefined ? {} : { inspectionStandard }),
  };
}

/** Makes the first ready request the second round of the first decided one. */
function withFurtherRound(rows: readonly WorklistRow[]): WorklistRow[] {
  const followed = rows.find((row) => row.state === 'decided');
  const further = rows.find((row) => row.state === 'ready');
  if (!followed || !further) throw new Error('The sample needs a decided and a ready request.');
  return rows.map((row) =>
    row === further ? { ...row, previousRequestId: followed.requestId, round: 2 } : row,
  );
}

const meta = {
  title: 'Quality/Inspector worklist',
  component: InspectorWorklist,
  args: {
    api: new MemoryQualityReadApi(),
    onOpenRequest: () => undefined,
    canMove: true,
    canAssign: true,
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

/**
 * The user may inspect: Ready cards lead with Start, In progress cards show progress and Continue,
 * and the standard chips filter the board; a started card leads with its standard's label.
 */
export const CanInspect: Story = {
  args: {
    api: new MemoryQualityReadApi(qualitySample.map(withInspectionProgress)),
    canInspect: true,
    canDecide: true,
    inspectionApi: new MemoryInspectionApi(),
    onOpenInspection: () => undefined,
  },
};

/** The first ready request is the second round of a lot: its card says so and names the request it follows. */
export const FurtherRound: Story = {
  args: {
    ...CanInspect.args,
    api: new MemoryQualityReadApi(withFurtherRound(qualitySample)),
    inspectionApi: Object.assign(new MemoryInspectionApi(), {
      run: () => Promise.resolve(sampledRunSample),
    }),
  },
};

/** Cards of a request that has no supplier or deadline: those facts are left out, never a dash. */
export const BareCards: Story = {
  args: {
    api: new MemoryQualityReadApi(
      qualitySample.map((row) => ({ ...row, supplier: null, dueDate: null, isOverdue: false })),
    ),
  },
};

/** My work: the board lists requests assigned to the signed-in person or started by them. */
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

/** The cards load; the tiles say the figures could not be loaded. */
export const FiguresFailed: Story = {
  args: { api: new FailedSummaryApi() },
};
