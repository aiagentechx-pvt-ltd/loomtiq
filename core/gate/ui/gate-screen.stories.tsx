import type { Meta, StoryObj } from '@storybook/react-vite';
import type { GateVisit, OnSiteVisits, OnSiteVisitsQuery, WaitingStatus } from '@loomtiq/contracts';
import { createGateSample, gateSamplePeople } from './gate-sample';
import { GateScreen } from './gate-screen';
import { MemoryGateApi } from './memory-gate-api';
import type { LoadWaiting } from './use-on-site-load';

const sample = createGateSample();

function sampleId(kind: number, index: number): string {
  return `0199b2a0-7c31-7abc-8def-${String(kind).padStart(2, '0')}${String(index).padStart(10, '0')}`;
}

const vehicleRefs = ['TRK-1', 'TRK-2', 'TRK-3'];
const phases = ['waiting', 'unloading', 'unloaded'] as const;

/** Vehicles on site, newest first, each with one expected receipt. */
const visits: GateVisit[] = vehicleRefs.map((vehicleRef, index) => ({
  id: sampleId(40, index + 1),
  vehicleRef,
  driverName: `Driver ${index + 1}`,
  gateInAt: `2026-12-01T0${7 - index}:00:00.000Z`,
  gateOutAt: null,
  recordedBy: gateSamplePeople.guard,
  expectedReceipts: [{ id: sampleId(41, index + 1), number: `ER-770${index + 1}` }],
  stop: null,
  dockDoor: null,
}));

/** Waiting figures for each receipt: a vehicle waiting, one unloading and one unloaded. */
const loadWaiting: LoadWaiting = async (expectedReceiptIds) =>
  expectedReceiptIds.flatMap((expectedReceiptId): WaitingStatus[] => {
    const index = visits.findIndex((visit) =>
      visit.expectedReceipts.some((receipt) => receipt.id === expectedReceiptId),
    );
    const visit = visits[index];
    if (!visit) {
      return [];
    }
    return [
      {
        ...sample.waitingStatus,
        expectedReceiptId,
        gateVisitId: visit.id,
        gateInAt: visit.gateInAt,
        phase: phases[index % phases.length] ?? 'waiting',
      },
    ];
  });

/** Answers the first on-site page with the given one, and every later page with nothing. */
class FixedOnSiteApi extends MemoryGateApi {
  constructor(private readonly page: OnSiteVisits) {
    super();
  }

  override onSite(query: OnSiteVisitsQuery = {}): Promise<OnSiteVisits> {
    if (query.pageToken !== undefined) {
      return Promise.resolve({ rows: [], nextPageToken: null, total: this.page.total });
    }
    return Promise.resolve(this.page);
  }
}

const meta = {
  title: 'Purchasing/Gate screen',
  component: GateScreen,
  args: {
    api: new FixedOnSiteApi({ rows: visits, nextPageToken: null, total: visits.length }),
    expectedReceiptChoices: [sample.choice],
    loadWaiting,
    dockDoors: [],
    canRecordGateIn: true,
    canRecordGateOut: true,
  },
} satisfies Meta<typeof GateScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Every vehicle on site fits on the first page: the count is the plain number. */
export const OnSiteComplete: Story = {};

/** The dock doors could not be read: one error with its retry, and Assign dock is off. */
export const DoorsNotRead: Story = { args: { hasDoorsReadFailed: true } };

/** The stop reasons could not be read: the hold card says so, with its retry. */
export const StopReasonsNotRead: Story = {
  args: { canHold: true, stopReasonsFailed: { onRetry: () => undefined } },
};

/** More vehicles are on site: the count reads "or more" and the list ends with Load more. */
export const OnSiteMore: Story = {
  args: {
    api: new FixedOnSiteApi({
      rows: visits,
      nextPageToken: visits[visits.length - 1]?.id ?? null,
      // The stub answers later pages with nothing, so the total is larger than the rows shown.
      total: visits.length + 2,
    }),
  },
};
