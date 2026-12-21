import type { ReactNode } from 'react';
import { quantitySchema, type Quantity } from '@loomtiq/contracts';
import {
  InlineAlert,
  QuantityField,
  quantityText,
  StatusChip,
  TextField,
  type LookupOption,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { validWeightTolerance, weightVariance, type GateWeightTolerance } from './weight-variance';

interface WeightDraft {
  value: string;
  unit: string;
}

/** What the guard has typed beside the vehicle, exactly as typed. */
export interface VisitDetailsDraft {
  driverPhone: string;
  containerRef: string;
  sealRef: string;
  invoiceRef: string;
  deliveryNoteRef: string;
  grossWeight: WeightDraft;
  invoiceGrossWeight: WeightDraft;
}

export const emptyVisitDetails: VisitDetailsDraft = {
  driverPhone: '',
  containerRef: '',
  sealRef: '',
  invoiceRef: '',
  deliveryNoteRef: '',
  grossWeight: { value: '', unit: '' },
  invoiceGrossWeight: { value: '', unit: '' },
};

type TextKey = 'driverPhone' | 'containerRef' | 'sealRef' | 'invoiceRef' | 'deliveryNoteRef';

const textFields = [
  { key: 'driverPhone', labelKey: 'gate.in.driverPhone', inputMode: 'tel' },
  { key: 'containerRef', labelKey: 'gate.in.container', inputMode: 'text' },
  { key: 'sealRef', labelKey: 'gate.in.seal', inputMode: 'text' },
  { key: 'invoiceRef', labelKey: 'gate.in.invoice', inputMode: 'text' },
  { key: 'deliveryNoteRef', labelKey: 'gate.in.deliveryNote', inputMode: 'text' },
] as const satisfies readonly { key: TextKey; labelKey: string; inputMode: 'tel' | 'text' }[];

const weightFields = [
  { key: 'grossWeight', labelKey: 'gate.in.grossWeight' },
  { key: 'invoiceGrossWeight', labelKey: 'gate.in.invoiceGrossWeight' },
] as const;

function textOrNull(text: string): string | null {
  const trimmed = text.trim();
  return trimmed === '' ? null : trimmed;
}

function weightOrNull(weight: WeightDraft, defaultUnit: string) {
  const value = weight.value.trim();
  return value === '' ? null : { value, unit: weight.unit || defaultUnit };
}

/** The `details` of the gate-in command: an untouched field is null, never an empty string. */
export function visitDetailsPayload(draft: VisitDetailsDraft, defaultUnit: string) {
  return {
    driverPhone: textOrNull(draft.driverPhone),
    containerRef: textOrNull(draft.containerRef),
    sealRef: textOrNull(draft.sealRef),
    invoiceRef: textOrNull(draft.invoiceRef),
    deliveryNoteRef: textOrNull(draft.deliveryNoteRef),
    grossWeight: weightOrNull(draft.grossWeight, defaultUnit),
    invoiceGrossWeight: weightOrNull(draft.invoiceGrossWeight, defaultUnit),
  };
}

type SealCheck = 'matches' | 'differs' | 'notEntered' | 'noPassSeal';

/** The typed seal against the one on the gate pass; only a typed seal on a pass with a seal is judged. */
export function sealCheck(typed: string, passSealRef: string | null): SealCheck {
  const seal = typed.trim();
  if (seal === '') return 'notEntered';
  if (passSealRef === null) return 'noPassSeal';
  return seal === passSealRef ? 'matches' : 'differs';
}

/** The typed seal against the verified pass's seal; shown only once a pass is verified. */
export function SealChip(props: { typed: string; passSealRef: string | null }) {
  const t = useMessages();
  const check = sealCheck(props.typed, props.passSealRef);
  if (check === 'matches') {
    return (
      <StatusChip tone="success">{t('gate.seal.matches', { no: props.typed.trim() })}</StatusChip>
    );
  }
  if (check === 'differs') {
    return (
      <StatusChip tone="warning">
        {t('gate.seal.differs', { seal: props.passSealRef ?? '' })}
      </StatusChip>
    );
  }
  return <StatusChip tone="neutral">{t(`gate.seal.${check}`)}</StatusChip>;
}

function WeightField(props: {
  labelKey: (typeof weightFields)[number]['labelKey'];
  name: string;
  weight: WeightDraft;
  units: readonly LookupOption[];
  defaultUnit: string;
  /** The units could not be read: the card says so once, so the field gives no "not set up" reason. */
  unitsFailed: boolean;
  error: string | undefined;
  onChange: (weight: WeightDraft) => void;
}) {
  const t = useMessages();
  const { weight, units } = props;
  if (units.length === 0) {
    return (
      <TextField
        labelKey={props.labelKey}
        name={props.name}
        value=""
        disabled
        hint={props.unitsFailed ? undefined : t('gate.weight.noUnits')}
      />
    );
  }
  return (
    <QuantityField
      labelKey={props.labelKey}
      name={props.name}
      value={weight.value}
      unitId={weight.unit || props.defaultUnit}
      units={units}
      error={props.error}
      onChange={(value) => props.onChange({ ...weight, value })}
      onUnitChange={(unit) => props.onChange({ ...weight, unit })}
    />
  );
}

function asQuantity(weight: WeightDraft, defaultUnit: string): Quantity | null {
  const parsed = quantitySchema.safeParse({
    value: weight.value.trim(),
    unit: weight.unit || defaultUnit,
  });
  return parsed.success ? parsed.data : null;
}

/** The weighed gross against the invoice gross; nothing until both are typed. */
function VarianceLine(props: {
  details: VisitDetailsDraft;
  defaultUnit: string;
  tolerance: GateWeightTolerance | undefined;
}) {
  const t = useMessages();
  const weighed = asQuantity(props.details.grossWeight, props.defaultUnit);
  const invoiced = asQuantity(props.details.invoiceGrossWeight, props.defaultUnit);
  if (weighed === null || invoiced === null) return null;
  const tolerance = validWeightTolerance(props.tolerance);
  const variance = weightVariance(weighed, invoiced, tolerance);
  if (variance.kind === 'differentUnits') {
    return <InlineAlert tone="info" title={t('gate.variance.differentUnits')} />;
  }
  const { difference, percent, unit, verdict } = variance;
  const amount = quantityText({ value: difference, unit });
  const title =
    percent === null
      ? t('gate.variance.noPercent', { amount })
      : t('gate.variance.line', { amount, percent });
  // A tolerance with no percent to judge says nothing, so the guard is not told "none is set".
  let note: string | undefined;
  if (!tolerance) note = t('gate.variance.noTolerance');
  else if (verdict !== null) note = t(`gate.variance.${verdict}`, { percent: tolerance.percent });
  return <InlineAlert tone="info" title={title} description={note} />;
}

export interface WeightUnitsFailed {
  onRetry: () => void;
}

export interface VisitDetailFieldsProps {
  details: VisitDetailsDraft;
  /** The units a weight may be typed in; without them the weight fields are off. */
  weightUnits: readonly LookupOption[] | undefined;
  /** Set when the host could not read the units: the fields stay off and the card offers a retry. */
  weightUnitsFailed: WeightUnitsFailed | undefined;
  /** The unit a weight has when the guard chose none: the first of `weightUnits`. */
  defaultWeightUnit: string;
  weightTolerance: GateWeightTolerance | undefined;
  /** Field errors by the contract's path, such as `details.sealRef`. */
  errors: Readonly<Record<string, string>>;
  /** Fields that lead the grid, such as the driver name. */
  children?: ReactNode;
  onChange: (details: VisitDetailsDraft) => void;
}

/** Driver phone to the invoice gross weight, in the mockup's order, with the weight check. */
export function VisitDetailFields(props: VisitDetailFieldsProps) {
  const { details, errors } = props;
  const t = useMessages();
  const units = props.weightUnits ?? [];
  const { weightUnitsFailed } = props;
  return (
    <>
      <div className="lq-form-grid">
        {props.children}
        {textFields.map((field) => (
          <TextField
            key={field.key}
            labelKey={field.labelKey}
            name={field.key}
            inputMode={field.inputMode}
            optional={field.key === 'deliveryNoteRef'}
            value={details[field.key]}
            error={errors[`details.${field.key}`]}
            onChange={(value) => props.onChange({ ...details, [field.key]: value })}
          />
        ))}
        {weightFields.map((field) => (
          <WeightField
            key={field.key}
            labelKey={field.labelKey}
            name={field.key}
            weight={details[field.key]}
            units={units}
            defaultUnit={props.defaultWeightUnit}
            unitsFailed={weightUnitsFailed !== undefined}
            error={errors[`details.${field.key}.value`] ?? errors[`details.${field.key}.unit`]}
            onChange={(weight) => props.onChange({ ...details, [field.key]: weight })}
          />
        ))}
      </div>
      {weightUnitsFailed ? (
        <InlineAlert
          tone="warning"
          title={t('gate.weight.unitsFailed')}
          action={{ label: t('list.error.retry'), onClick: weightUnitsFailed.onRetry }}
        />
      ) : null}
      <VarianceLine
        details={details}
        defaultUnit={props.defaultWeightUnit}
        tolerance={props.weightTolerance}
      />
    </>
  );
}
