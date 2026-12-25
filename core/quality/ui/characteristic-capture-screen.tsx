import { useState } from 'react';
import type { InspectionRun, InspectionStandard, InspectionUnitView } from '@loomtiq/contracts';
import {
  Button,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  MainAside,
  SectionCard,
  Stack,
  StatusChip,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { CharacteristicResultCard } from './characteristic-result-card';
import { CharacteristicRow } from './characteristic-row';
import type { QualityInspectionApi } from './quality-inspection-api';
import { useCharacteristicCommands } from './use-characteristic-commands';
import { useCharacteristicRun } from './use-characteristic-run';

export interface CharacteristicCaptureScreenProps {
  api: QualityInspectionApi;
  requestId: string;
  /** The user may record readings and finish units. */
  canCapture: boolean;
}

const captureCrumbs: Crumb[] = [
  { labelKey: 'nav.quality' },
  { labelKey: 'nav.quality.inspections' },
];

interface UnitListProps {
  units: readonly InspectionUnitView[];
  selectedId: string;
  onSelect: (inspectionUnitId: string) => void;
}

/** One button for each unit of the run, with its state. */
function UnitList({ units, selectedId, onSelect }: UnitListProps) {
  const t = useMessages();
  return units.map(({ inspectionUnitId, label, state }) => (
    <div key={inspectionUnitId} className="lq-page-actions">
      <Button
        kind={inspectionUnitId === selectedId ? 'tonal' : undefined}
        aria-current={inspectionUnitId === selectedId}
        onClick={() => onSelect(inspectionUnitId)}
      >
        {label}
      </Button>
      {state === 'finished' ? (
        <StatusChip tone="success" shape="circle">
          {t('inspection.capture.state.finished')}
        </StatusChip>
      ) : (
        <StatusChip tone="neutral" shape="dashed">
          {t('inspection.capture.state.open')}
        </StatusChip>
      )}
    </div>
  ));
}

interface CaptureWorkProps {
  api: QualityInspectionApi;
  run: InspectionRun;
  standard: InspectionStandard;
  canCapture: boolean;
  refresh: () => Promise<void>;
}

interface UnitWorkProps extends CaptureWorkProps {
  unit: InspectionUnitView;
  onSelect: (inspectionUnitId: string) => void;
}

/** The picked unit: a row for each characteristic, and beside them its result and the button that finishes it. */
function UnitWork({ api, run, standard, canCapture, refresh, unit, onSelect }: UnitWorkProps) {
  const t = useMessages();
  const commands = useCharacteristicCommands(api, refresh);
  const [finishProblem, setFinishProblem] = useState<string | null>(null);
  const { unitLabel } = run.standard;
  const { inspectionUnitId } = unit;
  const canEdit = canCapture && unit.state === 'open';

  function select(nextUnitId: string) {
    setFinishProblem(null);
    onSelect(nextUnitId);
  }

  async function finish() {
    setFinishProblem(await commands.finishUnit(inspectionUnitId));
  }

  const heading = t('inspection.capture.unit.heading', {
    unitLabel,
    label: unit.label,
    position: run.units.indexOf(unit) + 1,
    total: run.units.length,
  });
  return (
    <MainAside
      main={
        <Stack>
          <SectionCard
            title={t('inspection.capture.picker.title', { unitLabel: unitLabel.toLowerCase() })}
          >
            <UnitList units={run.units} selectedId={inspectionUnitId} onSelect={select} />
          </SectionCard>
          <SectionCard title={heading}>
            <Stack gap="small">
              {standard.characteristics.map((characteristic) => (
                <CharacteristicRow
                  key={`${inspectionUnitId}:${characteristic.code}`}
                  characteristic={characteristic}
                  inspectionUnitId={inspectionUnitId}
                  canEdit={canEdit}
                  commands={commands}
                  line={unit.measurements.find(
                    (measurement) => measurement.characteristicCode === characteristic.code,
                  )}
                />
              ))}
            </Stack>
          </SectionCard>
        </Stack>
      }
      aside={
        <Stack>
          {finishProblem === null ? null : <InlineAlert tone="error" title={finishProblem} />}
          <CharacteristicResultCard unit={unit} unitLabel={unitLabel} standard={standard} />
          <Button primary disabled={!canEdit || commands.isBusy} onClick={() => void finish()}>
            {t('inspection.characteristics.finish', { unitLabel: unitLabel.toLowerCase() })}
          </Button>
        </Stack>
      }
    />
  );
}

function CaptureWork(work: CaptureWorkProps) {
  const { units } = work.run;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const unit = units.find((candidate) => candidate.inspectionUnitId === selectedId) ?? units[0];
  if (unit === undefined) {
    return <EmptyState kind="nothing-yet" titleKey="inspection.capture.none" />;
  }
  return <UnitWork {...work} unit={unit} onSelect={setSelectedId} />;
}

/** Capture screen for a standard that judges each characteristic: pick a unit, record or void its readings, and finish it. */
export function CharacteristicCaptureScreen({
  api,
  requestId,
  canCapture,
}: CharacteristicCaptureScreenProps) {
  const t = useMessages();
  const { state, refresh, retry } = useCharacteristicRun(api, requestId);
  if (state.kind !== 'ready') {
    return (
      <PageFrame crumbs={captureCrumbs} titleKey="nav.quality.capture">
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
  const { run, standard } = state;
  return (
    <PageFrame
      crumbs={[...captureCrumbs, { label: run.standard.label }]}
      titleKey="inspection.capture.heading"
      titleVars={{ standard: run.standard.label }}
    >
      {standard === null ? (
        <InlineAlert
          tone="warning"
          title={t('inspection.characteristics.standardGone', {
            standard: run.standard.label,
            version: run.standard.version,
          })}
        />
      ) : (
        <CaptureWork
          api={api}
          run={run}
          standard={standard}
          canCapture={canCapture}
          refresh={refresh}
        />
      )}
    </PageFrame>
  );
}
