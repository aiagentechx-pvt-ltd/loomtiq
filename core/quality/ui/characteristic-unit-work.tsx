import { useId, useState } from 'react';
import type { InspectionRun, InspectionStandard, InspectionUnitView } from '@loomtiq/contracts';
import { Button, InlineAlert, MainAside, SectionCard, Stack, StatusChip } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { CharacteristicResultCard } from './characteristic-result-card';
import { CharacteristicRow, type ReadingDraft } from './characteristic-row';
import { FinishLotButton, type FinishLotButtonProps } from './finish-lot-dialog';
import type { QualityInspectionApi } from './quality-inspection-api';
import {
  useCharacteristicCommands,
  type CharacteristicCommands,
} from './use-characteristic-commands';

interface UnitPickerProps {
  run: InspectionRun;
  selectedId: string;
  /** A command is running: its answer belongs to the unit on screen. */
  isLocked: boolean;
  onSelect: (inspectionUnitId: string) => void;
}

/** One button for each unit of the run, with its state. */
function UnitPicker({ run, selectedId, isLocked, onSelect }: UnitPickerProps) {
  const t = useMessages();
  const unitLabel = run.standard.unitLabel.toLowerCase();
  return (
    <SectionCard title={t('inspection.capture.picker.title', { unitLabel })}>
      {run.units.map(({ inspectionUnitId, label, state }) => (
        <div key={inspectionUnitId} className="lq-page-actions">
          <Button
            kind={inspectionUnitId === selectedId ? 'tonal' : undefined}
            aria-current={inspectionUnitId === selectedId}
            disabled={isLocked}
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
      ))}
    </SectionCard>
  );
}

export interface CaptureWorkProps {
  api: QualityInspectionApi;
  run: InspectionRun;
  standard: InspectionStandard;
  canCapture: boolean;
  refresh: () => Promise<void>;
  /** Runs once the server has finished the lot. */
  onFinished: () => void;
}

interface CharacteristicUnitWorkProps extends CaptureWorkProps {
  unit: InspectionUnitView;
  onSelect: (inspectionUnitId: string) => void;
}

interface UnitAsideProps {
  unit: InspectionUnitView;
  unitLabel: string;
  standard: InspectionStandard;
  /** The names of the characteristics whose typed reading is not saved yet. */
  unsavedNames: readonly string[];
  problem: string | null;
  /** The user may finish, and no command is running. */
  canFinish: boolean;
  onFinish: () => void;
  lot: Omit<FinishLotButtonProps, 'disabled'>;
}

/** The unit's result, Finish, which waits while a typed reading is not saved, and Finish lot. */
function UnitAside({
  unit,
  unitLabel,
  standard,
  unsavedNames,
  problem,
  canFinish,
  onFinish,
  lot,
}: UnitAsideProps) {
  const t = useMessages();
  const unsavedId = useId();
  const isOpen = lot.run.state === 'open' && unit.state === 'open';
  const hasUnsaved = unsavedNames.length > 0;
  return (
    <Stack>
      {problem === null || !isOpen ? null : <InlineAlert tone="error" title={problem} />}
      <CharacteristicResultCard unit={unit} unitLabel={unitLabel} standard={standard} />
      <Button
        primary
        disabled={!canFinish || !isOpen || hasUnsaved}
        aria-describedby={hasUnsaved ? unsavedId : undefined}
        onClick={onFinish}
      >
        {t('inspection.characteristics.finish', { unitLabel: unitLabel.toLowerCase() })}
      </Button>
      {hasUnsaved ? (
        <p id={unsavedId} role="status">
          {t('inspection.characteristics.unsaved', { names: unsavedNames.join(', ') })}
        </p>
      ) : null}
      <FinishLotButton {...lot} disabled={!canFinish} />
    </Stack>
  );
}

interface UnitRow {
  characteristic: InspectionStandard['characteristics'][number];
  rowKey: string;
  line: InspectionUnitView['measurements'][number] | undefined;
  draft: ReadingDraft;
}

/** The unit's rows with what is typed in them. Drafts are kept for each unit, so picking another loses none. */
function useUnitRows(unit: InspectionUnitView, standard: InspectionStandard) {
  const [drafts, setDrafts] = useState<ReadonlyMap<string, ReadingDraft>>(new Map());
  const rows = standard.characteristics.map((characteristic): UnitRow => {
    const rowKey = `${unit.inspectionUnitId}:${characteristic.code}`;
    return {
      characteristic,
      rowKey,
      line: unit.measurements.find((line) => line.characteristicCode === characteristic.code),
      draft: drafts.get(rowKey) ?? { value: '', unit: characteristic.unit },
    };
  });
  const unsavedNames = rows
    .filter(({ line, draft }) => line === undefined && draft.value.trim() !== '')
    .map(({ characteristic }) => characteristic.label);

  function changeDraft(rowKey: string, draft: ReadingDraft) {
    setDrafts((current) => new Map(current).set(rowKey, draft));
  }

  return { rows, unsavedNames, changeDraft };
}

interface UnitReadingsProps {
  run: InspectionRun;
  unit: InspectionUnitView;
  rows: readonly UnitRow[];
  canEdit: boolean;
  commands: CharacteristicCommands;
  onDraft: (rowKey: string, draft: ReadingDraft) => void;
}

/** A row for each characteristic, under the unit's name and its place in the run. */
function UnitReadings({ run, unit, rows, canEdit, commands, onDraft }: UnitReadingsProps) {
  const t = useMessages();
  const heading = t('inspection.capture.unit.heading', {
    unitLabel: run.standard.unitLabel,
    label: unit.label,
    position: run.units.indexOf(unit) + 1,
    total: run.units.length,
  });
  return (
    <SectionCard title={heading}>
      <Stack gap="small">
        {rows.map(({ rowKey, ...row }) => (
          <CharacteristicRow
            key={rowKey}
            {...row}
            inspectionUnitId={unit.inspectionUnitId}
            canEdit={canEdit}
            commands={commands}
            onDraft={(draft) => onDraft(rowKey, draft)}
          />
        ))}
      </Stack>
    </SectionCard>
  );
}

/** The picked unit: a row for each characteristic, and beside them its result and Finish. */
export function CharacteristicUnitWork({
  api,
  run,
  standard,
  canCapture,
  refresh,
  onFinished,
  unit,
  onSelect,
}: CharacteristicUnitWorkProps) {
  const commands = useCharacteristicCommands(api, refresh);
  const { rows, unsavedNames, changeDraft } = useUnitRows(unit, standard);
  const [finishProblem, setFinishProblem] = useState<string | null>(null);
  const { inspectionUnitId } = unit;
  const canEdit = canCapture && run.state === 'open' && unit.state === 'open';

  async function finish() {
    setFinishProblem(await commands.finishUnit(inspectionUnitId));
  }

  return (
    <MainAside
      main={
        <Stack>
          <UnitPicker
            run={run}
            selectedId={inspectionUnitId}
            isLocked={commands.isBusy}
            onSelect={(nextUnitId) => {
              setFinishProblem(null);
              onSelect(nextUnitId);
            }}
          />
          <UnitReadings
            run={run}
            unit={unit}
            rows={rows}
            canEdit={canEdit}
            commands={commands}
            onDraft={(rowKey, draft) => {
              setFinishProblem(null);
              changeDraft(rowKey, draft);
            }}
          />
        </Stack>
      }
      aside={
        <UnitAside
          unit={unit}
          unitLabel={run.standard.unitLabel}
          standard={standard}
          unsavedNames={canEdit ? unsavedNames : []}
          problem={finishProblem}
          canFinish={canCapture && !commands.isBusy}
          onFinish={() => void finish()}
          lot={{ api, run, refresh, onFinished }}
        />
      }
    />
  );
}
