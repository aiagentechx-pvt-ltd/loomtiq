import { useState, type ReactNode } from 'react';
import type { InspectionRun, InspectionStandard, InspectionUnitView } from '@loomtiq/contracts';
import {
  FinishLotButton,
  shownUnit,
  unitsToInspect,
  type FinishLotButtonProps,
  type QualityInspectionApi,
} from '@loomtiq/quality/ui';
import { Button, EmptyState, ErrorState, InlineAlert, LoadingState, Stack } from '@loomtiq/ui/form';
import { PageFrame, UiKitProvider, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { AddDefectCard } from './add-defect-card';
import { DefectsAlongRoll, lengthUnitOf } from './defects-along-roll';
import { DefectsSoFarCard } from './defects-so-far-card';
import { DefectsTable } from './defects-table';
import { LotSoFarCard } from './lot-so-far-card';
import { TabletDefectPad } from './tablet-defect-pad';
import type { UnitListProps } from './unit-picker';
import { UnitResultCard } from './unit-result-card';
import { useCaptureCommands } from './use-capture-commands';
import { useInspectionRun, useRecordReading, type DefectCatalogue } from './use-inspection-run';
import { WorkLayout } from './work-layout';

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

/** The unit on screen: the one the inspector picked, or the next open one after the one they finished. */
interface UnitChoice {
  inspectionUnitId: string;
  isFinished: boolean;
}

/**
 * The next open unit is found in the run as it is after the finish: a failed unit can make the
 * sample larger, and then the unit that joined is next. With none left, the finished one stays.
 */
function chosenUnitId(run: InspectionRun, choice: UnitChoice | null): string | null {
  if (choice === null) return null;
  const { inspectionUnitId, isFinished } = choice;
  if (!isFinished) return inspectionUnitId;
  const index = run.units.findIndex((unit) => unit.inspectionUnitId === inspectionUnitId);
  return nextOpenUnit(run, index)?.inspectionUnitId ?? inspectionUnitId;
}

/** The unit to inspect after the one at `index` that is still open, going round the end of the list. */
function nextOpenUnit(run: InspectionRun, index: number): InspectionUnitView | undefined {
  const following = [...run.units.slice(index + 1), ...run.units.slice(0, index)];
  return unitsToInspect({ ...run, units: following }).find(
    (candidate) => candidate.state !== 'finished',
  );
}

interface UnitAsideProps {
  run: InspectionRun;
  unit: InspectionUnitView;
  standard: InspectionStandard | null;
  canFinish: boolean;
  onFinish: () => void;
  /** Shown inside the unit's result card; the tablet layout lists the defects here. */
  inResult?: ReactNode;
  layout?: 'tablet';
  lot: Pick<FinishLotButtonProps, 'api' | 'refresh' | 'onFinished'>;
}

/** The unit's live result, the lot so far and the buttons that finish the unit and the lot. */
function UnitAside({
  run,
  unit,
  standard,
  canFinish,
  onFinish,
  inResult,
  layout,
  lot,
}: UnitAsideProps) {
  const t = useMessages();
  const { unitLabel } = run.standard;
  return (
    <Stack>
      <UnitResultCard unit={unit} unitLabel={unitLabel} standard={standard} layout={layout}>
        {inResult}
      </UnitResultCard>
      <LotSoFarCard run={run} layout={layout} />
      <Button primary disabled={!canFinish || unit.state === 'finished'} onClick={onFinish}>
        {t('inspection.capture.finish', { unitLabel: unitLabel.toLowerCase() })}
      </Button>
      <FinishLotButton run={run} disabled={!canFinish} {...lot} />
    </Stack>
  );
}

interface DefectsPanelProps {
  api: Pick<QualityInspectionApi, 'uploadPhoto'>;
  unit: InspectionUnitView;
  catalogue: DefectCatalogue;
  alongUnit: string | null;
  unitLabel: string;
  canEdit: boolean;
  commands: ReturnType<typeof useCaptureCommands>;
  touch: boolean;
}

/** The form that adds a defect, where the unit's defects lie and their table; on a tablet, the tile pad without the table. */
function DefectsPanel({
  api,
  unit,
  catalogue,
  alongUnit,
  unitLabel,
  canEdit,
  commands,
  touch,
}: DefectsPanelProps) {
  const unitId = unit.inspectionUnitId;
  const alongRoll = <DefectsAlongRoll unit={unit} catalogue={catalogue} unitLabel={unitLabel} />;
  if (touch) {
    return (
      <>
        <TabletDefectPad
          key={`pad-${unitId}`}
          api={api}
          unit={unit}
          catalogue={catalogue}
          alongUnit={alongUnit}
          canAdd={canEdit}
          onAdd={commands.addDefect}
          onUndoLast={(lineId) => void commands.voidDefect(unitId, lineId)}
        />
        {alongRoll}
      </>
    );
  }
  return (
    <>
      <AddDefectCard
        key={`add-${unitId}`}
        api={api}
        unit={unit}
        catalogue={catalogue}
        alongUnit={alongUnit}
        canAdd={canEdit}
        onAdd={commands.addDefect}
      />
      {alongRoll}
      <DefectsTable
        unit={unit}
        catalogue={catalogue}
        canVoid={canEdit && unit.state !== 'finished'}
        onVoid={(lineId) => void commands.voidDefect(unitId, lineId)}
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
  /** Null when the user may not take a unit out of the sample. */
  takeOut: UnitListProps['takeOut'];
  canCapture: boolean;
  refresh: () => Promise<void>;
  onSelect: (inspectionUnitId: string) => void;
  /** The unit is finished, and the run was read again. */
  onUnitFinished: (inspectionUnitId: string) => void;
  onFinished: () => void;
  touch: boolean;
}

/** The picked unit: its readings and defects on the left, its live result, the lot and Finish on the right. */
function UnitWork({
  api,
  run,
  unit,
  index,
  standard,
  catalogue,
  takeOut,
  canCapture,
  refresh,
  onSelect,
  onUnitFinished,
  onFinished,
  touch,
}: UnitWorkProps) {
  const reading = useRecordReading(api, refresh);
  const commands = useCaptureCommands(api, refresh);
  const problem = commands.problem ?? reading.problem;
  const canEdit = canCapture && !reading.isBusy && !commands.isBusy;

  async function finishAndScanNext() {
    const isFinished = await commands.finishUnit(unit.inspectionUnitId);
    if (isFinished) onUnitFinished(unit.inspectionUnitId);
  }

  const aside = (
    <UnitAside
      run={run}
      unit={unit}
      standard={standard}
      canFinish={canEdit}
      onFinish={() => void finishAndScanNext()}
      layout={touch ? 'tablet' : undefined}
      inResult={touch ? <DefectsSoFarCard unit={unit} catalogue={catalogue} /> : undefined}
      lot={{ api, refresh, onFinished }}
    />
  );
  return (
    <WorkLayout
      run={run}
      unit={unit}
      index={index}
      standard={standard}
      readings={{ canRecord: canEdit, onRecord: reading.record, onSelect, takeOut }}
      touch={touch}
      alert={problem === null ? null : <InlineAlert tone="error" title={problem} />}
      defects={
        <DefectsPanel
          api={api}
          unit={unit}
          catalogue={catalogue}
          alongUnit={lengthUnitOf(standard)}
          unitLabel={run.standard.unitLabel}
          canEdit={canEdit}
          commands={commands}
          touch={touch}
        />
      }
      aside={aside}
    />
  );
}

interface CaptureBodyProps {
  api: QualityInspectionApi;
  run: InspectionRun;
  standard: InspectionStandard | null;
  catalogue: DefectCatalogue;
  /** Null when the user may not take a unit out of the sample. */
  takeOut: UnitListProps['takeOut'];
  canCapture: boolean;
  refresh: () => Promise<void>;
  onFinished: () => void;
  touch: boolean;
}

function CaptureBody({ run, ...work }: CaptureBodyProps) {
  const [choice, setChoice] = useState<UnitChoice | null>(null);
  const unit = shownUnit(run, chosenUnitId(run, choice));
  if (unit === undefined) {
    return <EmptyState kind="nothing-yet" titleKey="inspection.capture.none" />;
  }
  const index = run.units.indexOf(unit);
  const body = (
    <UnitWork
      run={run}
      unit={unit}
      index={index}
      onSelect={(inspectionUnitId) => setChoice({ inspectionUnitId, isFinished: false })}
      onUnitFinished={(inspectionUnitId) => setChoice({ inspectionUnitId, isFinished: true })}
      {...work}
    />
  );
  if (work.touch) return body;
  return (
    <PageFrame
      crumbs={[...captureCrumbs, { label: run.standard.label }]}
      titleKey="inspection.capture.heading"
      titleVars={{ standard: run.standard.label }}
    >
      {body}
    </PageFrame>
  );
}

/** Capture screen: pick a unit, record its readings and defects, and read the server's live result for it and for the lot so far. */
export function FourPointCaptureScreen({ touch = false, ...props }: FourPointCaptureScreenProps) {
  return touch ? (
    <UiKitProvider density="floor">
      <CaptureContent {...props} touch />
    </UiKitProvider>
  ) : (
    <CaptureContent {...props} touch={false} />
  );
}

function CaptureContent({
  api,
  requestId,
  canCapture,
  onFinished,
  touch,
}: Omit<FourPointCaptureScreenProps, 'touch'> & { touch: boolean }) {
  const { state, refresh, retry } = useInspectionRun(api, requestId);
  if (state.kind === 'ready') {
    return (
      <CaptureBody
        api={api}
        run={state.run}
        standard={state.standard}
        catalogue={state.catalogue}
        takeOut={canCapture ? { api, reasons: state.removalReasons, refresh } : null}
        canCapture={canCapture}
        refresh={refresh}
        onFinished={onFinished}
        touch={touch}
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
