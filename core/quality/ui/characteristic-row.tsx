import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from 'react';
import {
  captureErrors,
  signedQuantitySchema,
  type InspectionStandard,
  type InspectionUnitView,
} from '@loomtiq/contracts';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { Button, LookupSelect, TextField, unitSymbol } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { unitOptions } from './characteristic-units';
import type { CharacteristicCommands, CommandProblem } from './use-characteristic-commands';
import { VoidReadingDialog } from './void-reading-dialog';

type Characteristic = InspectionStandard['characteristics'][number];
type RecordedLine = InspectionUnitView['measurements'][number];

/** What is typed for one characteristic and not saved yet. */
export interface ReadingDraft {
  value: string;
  unit: string;
}

const ACTION_MIN_WIDTH_PX = 88;

const rowStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: `minmax(0, 2fr) minmax(0, 2fr) minmax(${String(ACTION_MIN_WIDTH_PX)}px, 1fr)`,
  alignItems: 'start',
  gap: 12,
};

/** Puts a button beside the fields' boxes, under a blank line as high as their labels. */
function RowAction({ children }: { children: ReactNode }) {
  return (
    <div className="lq-field">
      <span className="lq-field-label" aria-hidden="true">
        &nbsp;
      </span>
      <div>{children}</div>
    </div>
  );
}

export interface CharacteristicRowProps {
  characteristic: Characteristic;
  inspectionUnitId: string;
  /** The user may record on this unit and it is still open. */
  canEdit: boolean;
  commands: CharacteristicCommands;
  draft: ReadingDraft;
  onDraft: (draft: ReadingDraft) => void;
}

interface RowPartProps extends CharacteristicRowProps {
  /** The field that shows the reading, typed or recorded. */
  fieldRef: Ref<HTMLInputElement>;
  /** Why the last save was not accepted. */
  problem: CommandProblem | null;
  onProblem: (problem: CommandProblem | null) => void;
  /** The save or the void was answered, and the button that sent it may be gone. */
  onAnswered: () => void;
}

/** Sends the typed reading, and passes on why it was not accepted. */
function useSaveReading(row: RowPartProps) {
  const t = useMessages();
  const { characteristic, inspectionUnitId, commands, draft, onDraft, onProblem, onAnswered } = row;

  return async function save() {
    const typed = signedQuantitySchema.shape.value.safeParse(draft.value.trim());
    if (!typed.success) {
      onProblem({ sentence: t('inspection.capture.measure.invalid'), refusalCode: null });
      return;
    }
    const problem = await commands.record({
      inspectionUnitId,
      characteristicCode: characteristic.code,
      value: { value: typed.data, unit: draft.unit },
    });
    onProblem(problem);
    if (problem === null) onDraft({ value: '', unit: characteristic.unit });
    onAnswered();
  };
}

/** A value to type, the unit it was measured in and Save. A refusal shows under the value, which stays. */
function EntryRow(row: RowPartProps) {
  const t = useMessages();
  const save = useSaveReading(row);
  const { characteristic, canEdit, commands, draft, onDraft, problem, fieldRef } = row;
  const { code, label, required } = characteristic;
  return (
    <div style={rowStyle}>
      <TextField
        label={label}
        name={code}
        inputRef={fieldRef}
        value={draft.value}
        inputMode="decimal"
        required={required}
        readOnly={!canEdit}
        error={problem?.sentence}
        onChange={(value) => onDraft({ ...draft, value })}
      />
      <LookupSelect
        label={t('form.quantity.unit', { label })}
        name={`${code}-unit`}
        value={draft.unit}
        options={unitOptions(characteristic.unit)}
        disabled={!canEdit}
        onChange={(unit) => onDraft({ ...draft, unit })}
      />
      {canEdit ? (
        <RowAction>
          <Button
            disabled={commands.isBusy}
            aria-label={t('inspection.characteristics.saveRow', { label })}
            onClick={() => void save()}
          >
            {t('inspection.characteristics.save')}
          </Button>
        </RowAction>
      ) : null}
    </div>
  );
}

/** The refusals that say someone else recorded or voided the reading first. */
const overtakenCodes: ReadonlySet<string> = new Set([
  captureErrors.characteristicAlreadyRecorded.code,
  captureErrors.lineAlreadyVoided.code,
]);

function isOvertaken(problem: CommandProblem | null): boolean {
  return problem !== null && overtakenCodes.has(problem.refusalCode ?? '');
}

/**
 * A recorded value only reads: a mistake is voided with a reason and typed again. A refusal
 * shows here when someone else changed the reading first.
 */
function RecordedRow({
  characteristic,
  inspectionUnitId,
  canEdit,
  commands,
  line,
  fieldRef,
  onDraft,
  problem,
  onProblem,
  onAnswered,
}: RowPartProps & { line: RecordedLine }) {
  const t = useMessages();
  const { code, label } = characteristic;
  const [isVoiding, setIsVoiding] = useState(false);
  return (
    <div style={rowStyle}>
      <TextField
        label={label}
        name={code}
        inputRef={fieldRef}
        value={plainString(parseDecimal(line.value.value))}
        suffix={unitSymbol(line.value.unit)}
        error={isOvertaken(problem) ? problem?.sentence : undefined}
        readOnly
      />
      {canEdit ? (
        <RowAction>
          <Button
            disabled={commands.isBusy}
            aria-label={t('inspection.characteristics.voidRow', { label })}
            onClick={() => setIsVoiding(true)}
          >
            {t('inspection.characteristics.void')}
          </Button>
        </RowAction>
      ) : null}
      {isVoiding ? (
        <VoidReadingDialog
          characteristicLabel={label}
          isBusy={commands.isBusy}
          onVoid={async (reason) => {
            const { lineId } = line;
            // What was typed before the value was recorded must not come back into the empty row.
            onDraft({ value: '', unit: characteristic.unit });
            const refusal = await commands.voidReading({ inspectionUnitId, lineId, reason });
            onProblem(isOvertaken(refusal) ? refusal : null);
            if (refusal === null) onAnswered();
            return refusal?.sentence ?? null;
          }}
          onClose={() => setIsVoiding(false)}
        />
      ) : null}
    </div>
  );
}

/**
 * One characteristic of the picked unit: typed and saved, or recorded and voidable. The button
 * that was pressed goes away with the row's old form, so the focus moves to the row's field.
 */
export function CharacteristicRow({
  line,
  ...row
}: CharacteristicRowProps & { line: RecordedLine | undefined }) {
  const fieldRef = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<CommandProblem | null>(null);
  const [answeredCount, setAnsweredCount] = useState(0);
  useEffect(() => {
    if (answeredCount > 0) fieldRef.current?.focus();
  }, [answeredCount]);

  const part = {
    ...row,
    fieldRef,
    problem,
    onProblem: setProblem,
    onAnswered: () => setAnsweredCount((count) => count + 1),
  };
  return line === undefined ? (
    <EntryRow {...part} />
  ) : (
    // By line, so a void that is being typed never reaches a reading recorded after it.
    <RecordedRow key={line.lineId} {...part} line={line} />
  );
}
