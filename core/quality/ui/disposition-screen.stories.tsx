import { useEffect, useState } from 'react';
import { userEvent, within } from 'storybook/test';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { WorklistRow } from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import { DispositionScreen, type DispositionScreenProps } from './disposition-screen';
import { inspectionSetupSample } from './inspection-sample';
import type { InspectionReads } from './inspection-view';
import { MemoryInspectionApi } from './memory-inspection-api';
import { MemoryQualityApi } from './memory-quality-api';
import type { InspectionOutcome } from './quality-inspection-api';
import {
  failedReceiptRequestSample,
  passedReceiptRequestSample,
  readyRequestSample,
  sampledRunSample,
  siblingRequestSample,
} from './quality-decision-sample';
import { inspectionPlacesSample } from './quality-sample';

/** A ready lot whose receiving found nothing outside tolerance. */
const cleanRequestSample: WorklistRow = {
  ...readyRequestSample,
  requestId: '0199b2a0-7c31-7abc-8def-010000000003',
  number: 'INSP-00003',
};

/** A lot with everything the header can say: variant, deadline, place and flags. */
const fullHeaderSample: WorklistRow = {
  ...cleanRequestSample,
  requestId: '0199b2a0-7c31-7abc-8def-010000000004',
  number: 'INSP-00004',
  priority: 'urgent',
  isOverdue: true,
  variant: { id: '0199b2a0-7c31-7abc-8def-040000000001', code: 'V-1', label: 'Zinc coated' },
  dueDate: '2026-12-03',
  place: inspectionPlacesSample[0] ?? null,
};

/** A request whose units came in two lots. */
const severalLotsSample: WorklistRow = {
  ...cleanRequestSample,
  requestId: '0199b2a0-7c31-7abc-8def-010000000008',
  number: 'INSP-00008',
  lot: { code: 'GRN-00042-1', quantity: { value: '30', unit: 'KG' } },
  lots: [
    {
      code: 'LOT-7',
      quantity: { value: '20', unit: 'KG' },
      handlingUnitCodes: ['UNIT-1', 'UNIT-2'],
    },
    { code: 'LOT-9', quantity: { value: '10', unit: 'KG' }, handlingUnitCodes: ['UNIT-3'] },
  ],
  unitCount: 3,
};

/** Each render gets its own store, so a decision made in one story never leaks into another. */
function FreshDispositionScreen(props: Omit<DispositionScreenProps, 'api'>) {
  const [api] = useState(
    () =>
      new MemoryQualityApi([
        readyRequestSample,
        cleanRequestSample,
        fullHeaderSample,
        severalLotsSample,
      ]),
  );
  return <DispositionScreen api={api} {...props} />;
}

const sampleBusinessDate = '2026-12-01';

/** The answer of a command the memory API must accept; a refusal stops the story with the server's message. */
async function accepted<Result>(pending: Promise<InspectionOutcome<Result>>): Promise<Result> {
  const outcome = await pending;
  if (!outcome.ok) throw new Error(`The sample inspection was refused: ${outcome.failure.message}`);
  return outcome.result;
}

/**
 * Starts the request's inspection and finishes it: both units are measured, the first has no defect
 * and passes, the second has two and fails, so the lot fails.
 */
async function finishSampleInspection(api: MemoryInspectionApi, row: WorklistRow): Promise<void> {
  const envelope = () => ({ commandId: newCommandId(), businessDate: sampleBusinessDate });
  await accepted(
    api.startInspection({
      ...envelope(),
      requestId: row.requestId,
      expectedRequestVersion: row.version,
      standardCode: 'standard_a',
    }),
  );
  const started = await api.run(row.requestId);
  if (started === null) throw new Error(`The sample inspection of ${row.number} did not start.`);
  for (const [index, unit] of started.units.entries()) {
    const { inspectionUnitId } = unit;
    await accepted(
      api.recordResult({
        ...envelope(),
        inspectionUnitId,
        characteristicCode: 'width',
        value: { value: '1.500', unit: 'MTR' },
      }),
    );
    const defectCount = index === 0 ? 0 : 2;
    for (let defect = 0; defect < defectCount; defect += 1) {
      await accepted(
        api.recordDefect({
          ...envelope(),
          inspectionUnitId,
          defectCode: 'defect_a',
          severityClass: 'minor',
          along: null,
          zone: 'zone_a',
        }),
      );
    }
    await accepted(api.finishUnit({ ...envelope(), inspectionUnitId }));
  }
  await accepted(
    api.finishInspection({
      ...envelope(),
      requestId: row.requestId,
      expectedRequestVersion: started.requestVersion,
    }),
  );
}

/** The same screen over a request whose inspection is finished; it shows once the run is stored. */
function FinishedRunDispositionScreen(
  props: Omit<DispositionScreenProps, 'api' | 'inspectionApi'>,
) {
  const [inspectionApi] = useState(() => new MemoryInspectionApi());
  const [finishing] = useState(() => finishSampleInspection(inspectionApi, cleanRequestSample));
  const [isFinished, setIsFinished] = useState(false);
  useEffect(() => {
    void finishing.then(() => {
      setIsFinished(true);
    });
  }, [finishing]);
  return isFinished ? <FreshDispositionScreen inspectionApi={inspectionApi} {...props} /> : null;
}

const meta = {
  title: 'Quality/Disposition screen',
  component: FreshDispositionScreen,
  args: {
    requestId: cleanRequestSample.requestId,
    canDecide: true,
    onDecided: () => undefined,
  },
} satisfies Meta<typeof FreshDispositionScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** A lot ready for a decision: the four result tiles, the results card and the Disposition card with Release chosen. */
export const Ready: Story = {};

/** The lot has a package that weighed outside tolerance at receiving; its finding is a card after the results. */
export const WithFindings: Story = {
  args: { requestId: readyRequestSample.requestId },
};

/** The header names the variant, the deadline and the place, and flags Urgent and Overdue. */
export const FullHeader: Story = {
  args: { requestId: fullHeaderSample.requestId },
};

/** The units came in two lots: the heading names both, and a card lists the units of each. */
export const SeveralLots: Story = {
  args: { requestId: severalLotsSample.requestId },
};

/** Reject the lot is chosen: the remarks become a required reason and the button says Confirm reject. */
export const RejectChosen: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('radio', { name: 'Reject the lot' }));
  },
};

/** A finished run: two units with their measures, one failed, so the lot fails and Release is turned off. */
export const FinishedRun: Story = {
  render: (args) => <FinishedRunDispositionScreen {...args} />,
};

/** Partial release is chosen and a unit that passed is also ticked for rejection; the failed unit stays ticked and locked. */
export const PartialReleaseChosen: Story = {
  render: (args) => <FinishedRunDispositionScreen {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('radio', { name: /Partial release/ }));
    await userEvent.click(await canvas.findByRole('checkbox', { name: 'Reject Unit 1' }));
  },
};

function ReceiptDispositionScreen({
  sampleRows,
  ...screenProps
}: Omit<DispositionScreenProps, 'api'> & { sampleRows: readonly WorklistRow[] }) {
  const [api] = useState(() => new MemoryQualityApi(sampleRows));
  return <DispositionScreen api={api} {...screenProps} />;
}

/** The receipt failed: the banner says nothing can be released and Release is turned off. */
export const ReceiptFailed: Story = {
  render: (args) => (
    <ReceiptDispositionScreen
      {...args}
      sampleRows={[failedReceiptRequestSample, siblingRequestSample]}
      requestId={failedReceiptRequestSample.requestId}
    />
  ),
};

/** The receipt passed: the banner is neutral and Release stays available. */
export const ReceiptPassed: Story = {
  render: (args) => (
    <ReceiptDispositionScreen
      {...args}
      sampleRows={[passedReceiptRequestSample]}
      requestId={passedReceiptRequestSample.requestId}
    />
  ),
};

/** No receipt result yet: Record receipt result is available. */
export const NoReceiptResult: Story = {
  render: (args) => (
    <ReceiptDispositionScreen
      {...args}
      sampleRows={[readyRequestSample]}
      requestId={readyRequestSample.requestId}
    />
  ),
};

/** The record receipt result dialog is open. */
export const RecordReceiptDialogOpen: Story = {
  render: (args) => (
    <ReceiptDispositionScreen
      {...args}
      sampleRows={[readyRequestSample]}
      requestId={readyRequestSample.requestId}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Record receipt result' }));
  },
};

/** The reject whole receipt dialog is open. */
export const RejectWholeReceiptDialogOpen: Story = {
  render: (args) => (
    <ReceiptDispositionScreen
      {...args}
      sampleRows={[failedReceiptRequestSample, siblingRequestSample]}
      requestId={failedReceiptRequestSample.requestId}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(await canvas.findByRole('button', { name: 'Reject whole receipt' }));
  },
};

const sampledReads: InspectionReads = {
  run: () => Promise.resolve(sampledRunSample),
  setup: () => Promise.resolve(inspectionSetupSample),
};

/** Twelve of forty units inspected under a sampling plan that a failed unit raised. */
export const Sampled: Story = {
  render: (args) => (
    <ReceiptDispositionScreen
      {...args}
      inspectionApi={sampledReads}
      sampleRows={[{ ...readyRequestSample, unitCount: sampledRunSample.units.length }]}
      requestId={readyRequestSample.requestId}
    />
  ),
};

/** Hold and inspect more is chosen: five further units are asked for, and nothing moves. */
export const InspectMoreChosen: Story = {
  ...Sampled,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await canvas.findByText('Units inspected');
    await userEvent.click(canvas.getByRole('radio', { name: 'Hold and inspect more' }));
    await userEvent.type(canvas.getByRole('spinbutton', { name: /^Further units/ }), '5');
  },
};
