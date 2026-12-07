import { inboundStages, type InboundStage } from '@loomtiq/contracts';
import { LookupSelect, PlainDateField, type SelectOption } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

export interface InboundFilterValues {
  /** An empty string means every supplier or stage, and no limit for a date. */
  supplierId: string;
  stage: InboundStage | '';
  arrivalFrom: string;
  arrivalTo: string;
}

export const noInboundFilters: InboundFilterValues = {
  supplierId: '',
  stage: '',
  arrivalFrom: '',
  arrivalTo: '',
};

export function hasInboundFilter(values: InboundFilterValues): boolean {
  return Object.values(values).some((value) => value !== '');
}

function isInboundStage(value: string): value is InboundStage {
  return inboundStages.some((stage) => stage === value);
}

export interface InboundFiltersProps {
  values: InboundFilterValues;
  suppliers: readonly SelectOption<string>[];
  onChange: (values: InboundFilterValues) => void;
}

export function InboundFilters({ values, suppliers, onChange }: InboundFiltersProps) {
  const t = useMessages();
  const allLabel = t('purchasing.filter.all');
  const stageOptions: SelectOption<InboundStage | ''>[] = [
    { value: '', label: allLabel },
    ...inboundStages.map((stage) => ({ value: stage, label: t(`purchasing.stage.${stage}`) })),
  ];
  return (
    <div className="lq-form-grid">
      <LookupSelect
        labelKey="purchasing.filter.supplier"
        name="supplierId"
        filter
        placeholder={allLabel}
        value={values.supplierId}
        options={[{ value: '', label: allLabel }, ...suppliers]}
        onChange={(supplierId) => {
          onChange({ ...values, supplierId });
        }}
      />
      <LookupSelect
        labelKey="purchasing.filter.stage"
        name="stage"
        filter
        placeholder={allLabel}
        value={values.stage}
        options={stageOptions}
        onChange={(chosen) => {
          onChange({ ...values, stage: isInboundStage(chosen) ? chosen : '' });
        }}
      />
      <PlainDateField
        labelKey="purchasing.filter.arrivalFrom"
        name="arrivalFrom"
        value={values.arrivalFrom}
        optional
        onChange={(date) => {
          onChange({ ...values, arrivalFrom: date ?? '' });
        }}
      />
      <PlainDateField
        labelKey="purchasing.filter.arrivalTo"
        name="arrivalTo"
        value={values.arrivalTo}
        optional
        onChange={(date) => {
          onChange({ ...values, arrivalTo: date ?? '' });
        }}
      />
    </div>
  );
}
