import { useState } from 'react';
import type { InspectionRun, InspectionStandard, InspectionUnitView } from '@loomtiq/contracts';
import type { QualityInspectionApi } from '@loomtiq/quality/ui';
import {
  Button,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  MainAside,
  Stack,
} from '@loomtiq/ui/form';
import { PageFrame, UiKitProvider, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { AddDefectCard } from './add-defect-card';
import { DefectsTable } from './defects-table';
import { FinishLotButton, type FinishLotButtonProps } from './finish-lot-dialog';
import { LotSoFarCard } from './lot-so-far-card';
import { MeasurementsCard } from './measurements-card';
import { UnitPicker } from './unit-picker';
import { UnitResultCard } from './unit-result-card';
import { useCaptureCommands } from './use-capture-commands';
import {
  useInspectionRun,
  useRecordReading,
  type DefectCatalogue,
  type Reading,
} from './use-inspection-run';

export interface FourPointCaptureScreenProps {
  api: QualityInspectionApi;
  requestId: string;
  /** The user may record readings and defects. */
  canCapture: boolean;
  /** Called once the server has finished the lot. */
  onFinished: () => void;
  /** A tablet or other touch screen: floor density, so every control is large. */
  touch?: boolean;
}

const captureCrumbs: Crumb[] = [
  { labelKey: 'nav.quality' },
  { labelKey: 'nav.quality.inspections' },
];

/** The characteristic whose unit a position along the unit is given in. */
const LENGTH_CHARACTERISTIC = 'actual_length';

function lengthUnitOf(standard: InspectionStandard | null): string | null {
  return (
    standard?.characteristics.find(
      (characteristic) => characteristic.code === LENGTH_CHARACTERISTIC,
    )?.unit ?? null
  );
}

/** The unit after the one at `index` that is still open, going round the end of the list. */
function nextOpenUnit(
  units: readonly InspectionUnitView[],
  index: number,
): InspectionUnitView | undefined {
  const following = [...units.slice(index + 1), ...units.slice(0, index)];
  return following.find((candidate) => candidate.state !== 'finished');
}

interface UnitAsideProps {
  run: InspectionRun;
  unit: InspectionUnitView;
  standard: InspectionStandard | null;
  canFinish: boolean;
  onFinish: () => void;
  lot: Pick<FinishLotButtonProps, 'api' | 'refresh' | 'onFinished'>;
}

/** The unit's live result, the lot so far and the buttons that finish the unit and the lot. */
function UnitAside({ run, unit, standard, canFinish, onFinish, lot }: UnitAsideProps) {
  const t = useMessages();
  const { unitLabel } = run.standard;
  return (
    <Stack>
      <UnitResultCard unit={unit} unitLabel={unitLabel} standard={standard} />
      <LotSoFarCard run={run} />
      <Button primary disabled={!canFinish || unit.state === 'finished'} onClick={onFinish}>
        {t('inspection.capture.finish', { unitLabel: unitLabel.toLowerCase() })}
      </Button>
      <FinishLotButton run={run} disabled={!canFinish} {...lot} />
    </Stack>
  );
}

interface DefectsPanelProps {
  unit: InspectionUnitView;
  catalogue: DefectCatalogue;
  alongUnit: string | null;
  canEdit: boolean;
  commands: ReturnType<typeof useCaptureCommands>;
}

/** The form that adds a defect and the table of the unit's defects. */
function DefectsPanel({ unit, catalogue, alongUnit, canEdit, commands }: DefectsPanelProps) {
  const unitId = unit.inspectionUnitId;
  return (
    <>
      <AddDefectCard
        key={`add-${unitId}`}
        unit={unit}
        catalogue={catalogue}
        alongUnit={alongUnit}
        canAdd={canEdit}
        onAdd={commands.addDefect}
      />
      <DefectsTable
        unit={unit}
        catalogue={catalogue}
        canVoid={canEdit && unit.state !== 'finished'}
        onVoid={(lineId) => void commands.voidDefect(unitId, lineId)}
      />
    </>
  );
}

interface ReadingsPanelProps {
  run: InspectionRun;
  unit: InspectionUnitView;
  index: number;
  standard: InspectionStandard | null;
  canRecord: boolean;
  onRecord: (reading: Reading) => Promise<boolean>;
  onSelect: (inspectionUnitId: string) => void;
}

/** Pick a unit, and record its readings. */
function ReadingsPanel({
  run,
  unit,
  index,
  standard,
  canRecord,
  onRecord,
  onSelect,
}: ReadingsPanelProps) {
  const t = useMessages();
  const { unitLabel } = run.standard;
  return (
    <>
      <UnitPicker
        units={run.units}
        selectedId={unit.inspectionUnitId}
        unitLabel={unitLabel}
        onSelect={onSelect}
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
        canRecord={canRecord}
        onRecord={onRecord}
      />
    </>
  );
}

interface UnitWorkProps {
  api: QualityInspectionApi;
  run: InspectionRun;
  unit: InspectionUnitView;
  index: number;
  standard: InspectionStandard | null;
  catalogue: DefectCatalogue;
  canCapture: boolean;
  refresh: () => Promise<void>;
  onSelect: (inspectionUnitId: string) => void;
  onFinished: () => void;
}

/** The picked unit: its readings and defects on the left, its live result, the lot and Finish on the right. */
function UnitWork({
  api,
  run,
  unit,
  index,
  standard,
  catalogue,
  canCapture,
  refresh,
  onSelect,
  onFinished,
}: UnitWorkProps) {
  const reading = useRecordReading(api, refresh);
  const commands = useCaptureCommands(api, refresh);
  const problem = commands.problem ?? reading.problem;
  const canEdit = canCapture && !reading.isBusy && !commands.isBusy;
  const unitId = unit.inspectionUnitId;

  async function finishAndScanNext() {
    if (!(await commands.finishUnit(unitId))) return;
    const next = nextOpenUnit(run.units, index);
    if (next !== undefined) onSelect(next.inspectionUnitId);
  }

  return (
    <MainAside
      main={
        <Stack>
          {problem === null ? null : <InlineAlert tone="error" title={problem} />}
          <ReadingsPanel
            run={run}
            unit={unit}
            index={index}
            standard={standard}
            canRecord={canEdit}
            onRecord={reading.record}
            onSelect={onSelect}
          />
          <DefectsPanel
            unit={unit}
            catalogue={catalogue}
            alongUnit={lengthUnitOf(standard)}
            canEdit={canEdit}
            commands={commands}
          />
        </Stack>
      }
      aside={
        <UnitAside
          run={run}
          unit={unit}
          standard={standard}
          canFinish={canEdit}
          onFinish={() => void finishAndScanNext()}
          lot={{ api, refresh, onFinished }}
        />
      }
    />
  );
}

interface CaptureBodyProps {
  api: QualityInspectionApi;
  run: InspectionRun;
  standard: InspectionStandard | null;
  catalogue: DefectCatalogue;
  canCapture: boolean;
  refresh: () => Promise<void>;
  onFinished: () => void;
}

function CaptureBody({ run, ...work }: CaptureBodyProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const index = Math.max(
    0,
    run.units.findIndex((candidate) => candidate.inspectionUnitId === selectedId),
  );
  const unit = run.units[index];
  return (
    <PageFrame
      crumbs={[...captureCrumbs, { label: run.standard.label }]}
      titleKey="inspection.capture.heading"
      titleVars={{ standard: run.standard.label }}
    >
      {unit === undefined ? (
        <EmptyState kind="nothing-yet" titleKey="inspection.capture.none" />
      ) : (
        <UnitWork run={run} unit={unit} index={index} onSelect={setSelectedId} {...work} />
      )}
    </PageFrame>
  );
}

/** Capture screen: pick a unit, record its readings and defects, and read the server's live result for it and for the lot so far. */
export function FourPointCaptureScreen({ touch = false, ...props }: FourPointCaptureScreenProps) {
  return touch ? (
    <UiKitProvider density="floor">
      <CaptureContent {...props} />
    </UiKitProvider>
  ) : (
    <CaptureContent {...props} />
  );
}

function CaptureContent({
  api,
  requestId,
  canCapture,
  onFinished,
}: Omit<FourPointCaptureScreenProps, 'touch'>) {
  const { state, refresh, retry } = useInspectionRun(api, requestId);
  if (state.kind === 'ready') {
    return (
      <CaptureBody
        api={api}
        run={state.run}
        standard={state.standard}
        catalogue={state.catalogue}
        canCapture={canCapture}
        refresh={refresh}
        onFinished={onFinished}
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
