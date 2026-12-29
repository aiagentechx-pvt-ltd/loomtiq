import { useCallback, useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import type { InspectionRun, InspectionUnitView } from '@loomtiq/contracts';
import { newCommandId, SectionCard, Stack } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { samplingSample } from './inspection-sample';
import { MemoryInspectionApi } from './memory-inspection-api';
import { SampleChip } from './sample-chip';
import { sampleProgressLine, sampleSummaryLine } from './sample-summary';
import { TakeOutUnitButton } from './take-out-unit-dialog';

const requestId = '0199b2a0-7c31-7abc-8def-010000000001';

const removal: NonNullable<InspectionUnitView['removal']> = {
  reasonCode: 'damaged',
  reason: 'Damaged',
  recordedBy: 'Sample Inspector',
  recordedAt: '2026-12-01T08:00:00.000Z',
};

/** The states of a unit that the parts tell apart, one for each of the first units. */
const unitChanges: readonly Partial<InspectionUnitView>[] = [
  {},
  { state: 'finished' },
  { sampleOrigin: 'flag' },
  { sampleOrigin: 'failed_unit' },
  { sampleOrigin: 'inspector' },
  { sampleOrigin: null, removal },
  {},
];

/** Every state at once, as the server would answer it. The store itself makes only some of them. */
class EveryStateApi extends MemoryInspectionApi {
  override async run(id: string): Promise<InspectionRun | null> {
    const run = await super.run(id);
    if (!run?.sample) return run;
    const units = run.units.slice(0, unitChanges.length);
    return {
      ...run,
      units: units.map((unit, index) => ({ ...unit, ...unitChanges[index] })),
      sample: { ...run.sample, unitsInSample: 5, unitsFinished: 1, raised: true },
    };
  }
}

function SampleParts() {
  const t = useMessages();
  const [api] = useState(() => new EveryStateApi(samplingSample));
  const [run, setRun] = useState<InspectionRun | null>(null);
  const refresh = useCallback(async () => setRun(await api.run(requestId)), [api]);
  useEffect(() => {
    void api
      .startInspection({
        commandId: newCommandId(),
        businessDate: '2026-12-01',
        requestId,
        expectedRequestVersion: 1,
        standardCode: 'standard_a',
      })
      .then(refresh);
  }, [api, refresh]);
  if (!run?.sample) return null;
  return (
    <SectionCard title={sampleSummaryLine(run.sample, run.standard, t)}>
      <Stack gap="small">
        <p>{sampleProgressLine(run.sample, t)}</p>
        {run.units.map((unit) => (
          <div key={unit.inspectionUnitId} className="lq-page-actions">
            <strong>{unit.label}</strong>
            <SampleChip run={run} unit={unit} />
            <TakeOutUnitButton
              api={api}
              run={run}
              unit={unit}
              reasons={samplingSample.setup.unitRemovalReasons}
              disabled={false}
              refresh={refresh}
            />
          </div>
        ))}
      </Stack>
    </SectionCard>
  );
}

const meta = {
  title: 'Quality/Sample parts',
  component: SampleParts,
} satisfies Meta<typeof SampleParts>;
export default meta;

/** The summary, and for each unit where it came from and whether it may be taken out. */
export const EveryState: StoryObj<typeof meta> = {};
