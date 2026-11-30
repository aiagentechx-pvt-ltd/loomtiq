import { inboundStages, type InboundBoardRow } from '@loomtiq/contracts';
import { PlainDateField, Select, type SelectOption } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

type InboundStage = InboundBoardRow['stage'];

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
      <Select
        aria-label={t('purchasing.filter.supplier')}
        value={values.supplierId}
        options={[{ value: '', label: allLabel }, ...suppliers]}
        onChange={(supplierId) => {
          onChange({ ...values, supplierId });
        }}
      />
      <Select
        aria-label={t('purchasing.filter.stage')}
        value={values.stage}
        options={stageOptions}
        onChange={(stage) => {
          onChange({ ...values, stage });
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
