import { useState } from 'react';
import {
  signedQuantitySchema,
  type InspectionStandard,
  type InspectionUnitView,
} from '@loomtiq/contracts';
import { QuantityField, SectionCard, Stack, unitSymbol } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { Reading } from './use-inspection-run';

type Characteristic = InspectionStandard['characteristics'][number];

/** The words of the characteristics this edition's standards measure; the field's label is a catalogue key. */
const characteristicWords = new Map<string, MessageKey>([
  ['actual_length', 'inspection.capture.characteristic.actual_length'],
  ['cuttable_width', 'inspection.capture.characteristic.cuttable_width'],
]);

function labelKeyOf(code: string): MessageKey {
  return characteristicWords.get(code) ?? 'inspection.capture.characteristic.other';
}

interface MeasurementFieldProps {
  characteristic: Characteristic;
  unit: InspectionUnitView;
  isReadOnly: boolean;
  onRecord: (reading: Reading) => Promise<boolean>;
}

/** Editing a recorded value voids its line and records the new one: the server never changes a line. */
function MeasurementField({ characteristic, unit, isReadOnly, onRecord }: MeasurementFieldProps) {
  const t = useMessages();
  const line = unit.measurements.find(
    (candidate) => candidate.characteristicCode === characteristic.code,
  );
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | undefined>(undefined);
  const unitCode = line?.value.unit ?? characteristic.unit;

  async function commit() {
    if (draft === null || draft === line?.value.value) {
      setDraft(null);
      return;
    }
    const value = signedQuantitySchema.shape.value.safeParse(draft.trim());
    if (!value.success) {
      setError(t('inspection.capture.measure.invalid'));
      return;
    }
    setError(undefined);
    const isRecorded = await onRecord({
      inspectionUnitId: unit.inspectionUnitId,
      characteristicCode: characteristic.code,
      value: { value: value.data, unit: unitCode },
      replacingLineId: line?.lineId ?? null,
    });
    if (isRecorded) setDraft(null);
  }

  return (
    <QuantityField
      labelKey={labelKeyOf(characteristic.code)}
      name={characteristic.code}
      value={draft ?? line?.value.value ?? ''}
      unitId={unitCode}
      units={[{ value: unitCode, label: unitSymbol(unitCode) }]}
      required={characteristic.required}
      readOnly={isReadOnly}
      error={error}
      onChange={setDraft}
      onBlur={() => void commit()}
    />
  );
}

interface MeasurementFieldsProps {
  unit: InspectionUnitView;
  characteristics: readonly Characteristic[];
  canRecord: boolean;
  onRecord: (reading: Reading) => Promise<boolean>;
}

/** One field for each of the standard's characteristics; the caller lays them out. A finished unit, or a user without the right, only reads. */
export function MeasurementFields({
  unit,
  characteristics,
  canRecord,
  onRecord,
}: MeasurementFieldsProps) {
  return (
    <>
      {characteristics.map((characteristic) => (
        <MeasurementField
          key={characteristic.code}
          characteristic={characteristic}
          unit={unit}
          isReadOnly={!canRecord || unit.state === 'finished'}
          onRecord={onRecord}
        />
      ))}
    </>
  );
}

export interface MeasurementsCardProps extends MeasurementFieldsProps {
  /** "Roll R-0058 · 3 of 6": the heading, already worded. */
  heading: string;
}

/** The characteristics' fields stacked in a card. */
export function MeasurementsCard({ heading, ...fields }: MeasurementsCardProps) {
  return (
    <SectionCard title={heading}>
      <Stack gap="small">
        <MeasurementFields {...fields} />
      </Stack>
    </SectionCard>
  );
}
