import { useState, type CSSProperties, type ReactNode } from 'react';
import {
  signedQuantitySchema,
  type InspectionStandard,
  type InspectionUnitView,
} from '@loomtiq/contracts';
import { Button, LookupSelect, TextField, unitSymbol } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { unitOptions } from './characteristic-units';
import type { CharacteristicCommands } from './use-characteristic-commands';
import { VoidReadingDialog } from './void-reading-dialog';

type Characteristic = InspectionStandard['characteristics'][number];
type RecordedLine = InspectionUnitView['measurements'][number];

const rowStyle: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'minmax(0, 2fr) minmax(0, 2fr) minmax(88px, 1fr)',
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
}

/** A value to type, the unit it was measured in and Save. A refusal shows under the value, which stays. */
function EntryRow({ characteristic, inspectionUnitId, canEdit, commands }: CharacteristicRowProps) {
  const t = useMessages();
  const { code, label, required } = characteristic;
  const [value, setValue] = useState('');
  const [unitCode, setUnitCode] = useState(characteristic.unit);
  const [problem, setProblem] = useState<string | undefined>(undefined);

  async function save() {
    const typed = signedQuantitySchema.shape.value.safeParse(value.trim());
    if (!typed.success) {
      setProblem(t('inspection.capture.measure.invalid'));
      return;
    }
    const refusal = await commands.record({
      inspectionUnitId,
      characteristicCode: code,
      value: { value: typed.data, unit: unitCode },
    });
    setProblem(refusal ?? undefined);
  }

  return (
    <div style={rowStyle}>
      <TextField
        label={label}
        name={code}
        value={value}
        inputMode="decimal"
        required={required}
        readOnly={!canEdit}
        error={problem}
        onChange={setValue}
      />
      <LookupSelect
        label={t('form.quantity.unit', { label })}
        name={`${code}-unit`}
        value={unitCode}
        options={unitOptions(characteristic.unit)}
        disabled={!canEdit}
        onChange={setUnitCode}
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

/** A recorded value only reads: a mistake is voided with a reason and typed again. */
function RecordedRow({
  characteristic,
  inspectionUnitId,
  canEdit,
  commands,
  line,
}: CharacteristicRowProps & { line: RecordedLine }) {
  const t = useMessages();
  const { code, label } = characteristic;
  const [isVoiding, setIsVoiding] = useState(false);
  return (
    <div style={rowStyle}>
      <TextField
        label={label}
        name={code}
        value={line.value.value}
        suffix={unitSymbol(line.value.unit)}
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
          onVoid={(reason) =>
            commands.voidReading({ inspectionUnitId, lineId: line.lineId, reason })
          }
          onClose={() => setIsVoiding(false)}
        />
      ) : null}
    </div>
  );
}

/** One characteristic of the picked unit: typed and saved, or recorded and voidable. */
export function CharacteristicRow({
  line,
  ...row
}: CharacteristicRowProps & { line: RecordedLine | undefined }) {
  return line === undefined ? <EntryRow {...row} /> : <RecordedRow {...row} line={line} />;
}
