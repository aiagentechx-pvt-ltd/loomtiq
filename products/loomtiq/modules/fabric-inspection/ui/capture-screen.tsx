import { useState } from 'react';
import type { InspectionRun, InspectionStandard } from '@loomtiq/contracts';
import type { QualityInspectionApi } from '@loomtiq/quality/ui';
import {
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  MainAside,
  Stack,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { LotSoFarCard } from './lot-so-far-card';
import { MeasurementsCard } from './measurements-card';
import { UnitPicker } from './unit-picker';
import { UnitResultCard } from './unit-result-card';
import { useInspectionRun, useRecordReading } from './use-inspection-run';

export interface FourPointCaptureScreenProps {
  api: QualityInspectionApi;
  requestId: string;
  /** The user may record readings. */
  canCapture: boolean;
  /** Called when the inspector finishes the inspection. The finish action is built in FPI-23. */
  onFinished: () => void;
}

const captureCrumbs: Crumb[] = [
  { labelKey: 'nav.quality' },
  { labelKey: 'nav.quality.inspections' },
];

interface CaptureBodyProps {
  api: QualityInspectionApi;
  run: InspectionRun;
  standard: InspectionStandard | null;
  canCapture: boolean;
  refresh: () => Promise<void>;
}

function CaptureBody({ api, run, standard, canCapture, refresh }: CaptureBodyProps) {
  const t = useMessages();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const reading = useRecordReading(api, refresh);
  const index = Math.max(
    0,
    run.units.findIndex((candidate) => candidate.inspectionUnitId === selectedId),
  );
  const unit = run.units[index];
  const { unitLabel } = run.standard;
  return (
    <PageFrame
      crumbs={[...captureCrumbs, { label: run.standard.label }]}
      titleKey="inspection.capture.heading"
      titleVars={{ standard: run.standard.label }}
    >
      {unit === undefined ? (
        <EmptyState kind="nothing-yet" titleKey="inspection.capture.none" />
      ) : (
        <MainAside
          main={
            <Stack>
              {reading.problem === null ? null : (
                <InlineAlert tone="error" title={reading.problem} />
              )}
              <UnitPicker
                units={run.units}
                selectedId={unit.inspectionUnitId}
                unitLabel={unitLabel}
                onSelect={setSelectedId}
              />
              <MeasurementsCard
                key={unit.inspectionUnitId}
                unit={unit}
                heading={t('inspection.capture.unit.heading', {
                  unitLabel,
                  label: unit.label,
                  position: index + 1,
                  total: run.units.length,
                })}
                characteristics={standard?.characteristics ?? []}
                canRecord={canCapture && !reading.isBusy}
                onRecord={reading.record}
              />
            </Stack>
          }
          aside={
            <Stack>
              <UnitResultCard unit={unit} unitLabel={unitLabel} standard={standard} />
              <LotSoFarCard run={run} />
            </Stack>
          }
        />
      )}
    </PageFrame>
  );
}

/** Capture screen A: pick a unit, record its length and width, and read the server's live result for it and for the lot so far. */
export function FourPointCaptureScreen({
  api,
  requestId,
  canCapture,
}: FourPointCaptureScreenProps) {
  const { state, refresh, retry } = useInspectionRun(api, requestId);
  if (state.kind === 'ready') {
    return (
      <CaptureBody
        api={api}
        run={state.run}
        standard={state.standard}
        canCapture={canCapture}
        refresh={refresh}
      />
    );
  }
  return (
    <PageFrame crumbs={captureCrumbs} titleKey="nav.quality">
      {state.kind === 'loading' ? <LoadingState /> : null}
      {state.kind === 'failed' ? (
        <ErrorState titleKey="inspection.capture.error.load" onRetry={retry} />
      ) : null}
      {state.kind === 'none' ? (
        <EmptyState kind="nothing-yet" titleKey="inspection.capture.none" />
      ) : null}
    </PageFrame>
  );
}
