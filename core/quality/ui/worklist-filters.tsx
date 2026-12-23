import { inspectionKinds, type WorklistRow } from '@loomtiq/contracts';
import { ChipTabs, LookupSelect, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { StandardChoice } from './worklist-standards';

type InspectionKind = WorklistRow['kind'];

export interface WorklistFilterValues {
  search: string;
  /** An empty string means every kind. */
  kind: InspectionKind | '';
  /** An empty string means every standard. */
  standardCode: string;
}

function isInspectionKind(value: string): value is InspectionKind {
  return inspectionKinds.some((kind) => kind === value);
}

export const noWorklistFilters: WorklistFilterValues = { search: '', kind: '', standardCode: '' };

export interface WorklistFiltersProps {
  values: WorklistFilterValues;
  onChange: (values: WorklistFilterValues) => void;
  /** The standards to offer as chips; none, and the chips are left out. */
  standards: readonly StandardChoice[];
}

/** One row: the chips (All, then one per standard), the search box, then the inspection kind. */
export function WorklistFilters({ values, onChange, standards }: WorklistFiltersProps) {
  const t = useMessages();
  const kindOptions = [
    { value: '', label: t('quality.filter.allKinds') },
    ...inspectionKinds.map((kind) => ({ value: kind, label: t(`quality.kind.${kind}`) })),
  ];
  const standardTabs = [
    { key: '', label: t('quality.filter.all') },
    ...standards.map(({ code, label }) => ({ key: code, label })),
  ];
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12 }}>
      {standards.length === 0 ? null : (
        <ChipTabs
          aria-label={t('quality.filter.standardTabs')}
          active={values.standardCode}
          items={standardTabs}
          onChange={(standardCode) => {
            onChange({ ...values, standardCode });
          }}
        />
      )}
      <div style={{ width: 260 }}>
        <TextField
          labelKey="quality.filter.search"
          name="search"
          filter
          value={values.search}
          onChange={(search) => {
            onChange({ ...values, search });
          }}
        />
      </div>
      <div style={{ width: 200 }}>
        <LookupSelect
          labelKey="quality.filter.kind"
          name="kind"
          filter
          placeholder={t('quality.filter.allKinds')}
          value={values.kind}
          options={kindOptions}
          onChange={(chosen) => {
            onChange({ ...values, kind: isInspectionKind(chosen) ? chosen : '' });
          }}
        />
      </div>
    </div>
  );
}
