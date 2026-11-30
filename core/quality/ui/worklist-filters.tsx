import { inspectionKinds, type WorklistRow } from '@loomtiq/contracts';
import { PlainDateField, Select, TextField, type SelectOption } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

type InspectionKind = WorklistRow['kind'];

export interface WorklistFilterValues {
  search: string;
  /** An empty string means every kind, and no limit for the date. */
  kind: InspectionKind | '';
  dueTo: string;
}

export const noWorklistFilters: WorklistFilterValues = { search: '', kind: '', dueTo: '' };

export interface WorklistFiltersProps {
  values: WorklistFilterValues;
  onChange: (values: WorklistFilterValues) => void;
}

export function WorklistFilters({ values, onChange }: WorklistFiltersProps) {
  const t = useMessages();
  const kindOptions: SelectOption<InspectionKind | ''>[] = [
    { value: '', label: t('quality.filter.all') },
    ...inspectionKinds.map((kind) => ({ value: kind, label: t(`quality.kind.${kind}`) })),
  ];
  return (
    <div className="lq-form-grid">
      <TextField
        labelKey="quality.filter.search"
        name="search"
        value={values.search}
        onChange={(search) => {
          onChange({ ...values, search });
        }}
      />
      <Select
        aria-label={t('quality.filter.kind')}
        value={values.kind}
        options={kindOptions}
        onChange={(kind) => {
          onChange({ ...values, kind });
        }}
      />
      <PlainDateField
        labelKey="quality.filter.dueBy"
        name="dueBy"
        value={values.dueTo}
        optional
        onChange={(date) => {
          onChange({ ...values, dueTo: date ?? '' });
        }}
      />
    </div>
  );
}
