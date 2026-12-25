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
  /** The unit and the run still take readings. */
  isOpen: boolean;
  /** The typed readings of every unit that are not saved yet. */
  unsaved: readonly UnsavedReading[];
  problem: string | null;
  /** The user may capture, and no command is running. */
  canSend: boolean;
  onFinish: () => void;
  lot: Omit<FinishLotButtonProps, 'disabled' | 'reasonId'>;
}

/**
 * The unit's result, the button that finishes the unit and the button that finishes the lot. Both
 * wait while a typed reading they would drop is not saved.
 */
function UnitAside({
  unit,
  unitLabel,
  standard,
  isOpen,
  unsaved,
  problem,
  canSend,
  onFinish,
  lot,
}: UnitAsideProps) {
  const t = useMessages();
  const unsavedId = useId();
  const lotReasonId = unsaved.length > 0 ? unsavedId : undefined;
  const isUnitUnsaved = unsaved.some((reading) => reading.unit === unit);
  return (
    <Stack>
      {problem === null || !isOpen ? null : <InlineAlert tone="error" title={problem} />}
      <CharacteristicResultCard unit={unit} unitLabel={unitLabel} standard={standard} />
      <Button
        primary
        disabled={!canSend || !isOpen || isUnitUnsaved}
        aria-describedby={isUnitUnsaved ? unsavedId : undefined}
        onClick={onFinish}
      >
        {t('inspection.characteristics.finish', { unitLabel: unitLabel.toLowerCase() })}
      </Button>
      {unsaved.length > 0 ? (
        <p id={unsavedId} role="status">
          {t('inspection.characteristics.unsaved', {
            names: unsaved.map((reading) => `${reading.unit.label} ${reading.name}`).join(', '),
          })}
        </p>
      ) : null}
      <FinishLotButton {...lot} disabled={!canSend || unsaved.length > 0} reasonId={lotReasonId} />
    </Stack>
  );
}

interface UnitRow {
  characteristic: InspectionStandard['characteristics'][number];
  rowKey: string;
  line: InspectionUnitView['measurements'][number] | undefined;
  draft: ReadingDraft;
}

/** A typed reading that is not saved yet: its unit and the characteristic's name. */
interface UnsavedReading {
  unit: InspectionUnitView;
  name: string;
}

/** Each unit's rows with what is typed in them. Drafts are kept for each unit, so picking another loses none. */
function useUnitRows(run: InspectionRun, standard: InspectionStandard) {
  const [drafts, setDrafts] = useState<ReadonlyMap<string, ReadingDraft>>(new Map());

  function rowsOf(unit: InspectionUnitView): UnitRow[] {
    return standard.characteristics.map((characteristic) => {
      const rowKey = `${unit.inspectionUnitId}:${characteristic.code}`;
      return {
        characteristic,
        rowKey,
        line: unit.measurements.find((line) => line.characteristicCode === characteristic.code),
        draft: drafts.get(rowKey) ?? { value: '', unit: characteristic.unit },
      };
    });
  }

  const openUnits = run.state === 'open' ? run.units.filter((unit) => unit.state === 'open') : [];
  const unsaved = openUnits.flatMap((unit) =>
    rowsOf(unit)
      .filter(({ line, draft }) => line === undefined && draft.value.trim() !== '')
      .map(({ characteristic }): UnsavedReading => ({ unit, name: characteristic.label })),
  );

  function changeDraft(rowKey: string, draft: ReadingDraft) {
    setDrafts((current) => new Map(current).set(rowKey, draft));
  }

  return { rowsOf, unsaved, changeDraft };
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
  const { rowsOf, unsaved, changeDraft } = useUnitRows(run, standard);
  const [finishProblem, setFinishProblem] = useState<string | null>(null);
  const isOpen = run.state === 'open' && unit.state === 'open';

  async function finish() {
    const refusal = await commands.finishUnit(unit.inspectionUnitId);
    setFinishProblem(refusal?.sentence ?? null);
  }

  return (
    <MainAside
      main={
        <Stack>
          <UnitPicker
            run={run}
            selectedId={unit.inspectionUnitId}
            isLocked={commands.isBusy}
            onSelect={(nextUnitId) => {
              setFinishProblem(null);
              onSelect(nextUnitId);
            }}
          />
          <UnitReadings
            run={run}
            unit={unit}
            rows={rowsOf(unit)}
            canEdit={canCapture && isOpen}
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
          isOpen={isOpen}
          unsaved={unsaved}
          problem={finishProblem}
          canSend={canCapture && !commands.isBusy}
          onFinish={() => void finish()}
          lot={{ api, run, refresh, onFinished }}
        />
      }
    />
  );
}
