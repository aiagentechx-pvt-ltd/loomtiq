import { inspectionKinds, type WorklistRow } from '@loomtiq/contracts';
import { ChipTabs, PlainDateField, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

type InspectionKind = WorklistRow['kind'];

export interface WorklistFilterValues {
  search: string;
  /** An empty string means every kind, and no limit for the date. */
  kind: InspectionKind | '';
  dueTo: string;
}

const allKindsTab = 'all';

type KindTab = typeof allKindsTab | InspectionKind;

function kindFilterOf(tab: KindTab): InspectionKind | '' {
  return tab === allKindsTab ? '' : tab;
}

export const noWorklistFilters: WorklistFilterValues = { search: '', kind: '', dueTo: '' };

export interface WorklistFiltersProps {
  values: WorklistFilterValues;
  onChange: (values: WorklistFilterValues) => void;
}

export function WorklistFilters({ values, onChange }: WorklistFiltersProps) {
  const t = useMessages();
  const tabs: { key: KindTab; label: string }[] = [
    { key: allKindsTab, label: t('quality.filter.all') },
    ...inspectionKinds.map((kind) => ({ key: kind, label: t(`quality.kind.${kind}`) })),
  ];
  return (
    <>
      <ChipTabs
        aria-label={t('quality.filter.kindTabs')}
        active={values.kind === '' ? allKindsTab : values.kind}
        items={tabs}
        onChange={(tab) => {
          onChange({ ...values, kind: kindFilterOf(tab) });
        }}
      />
      <div className="lq-form-grid">
        <TextField
          labelKey="quality.filter.search"
          name="search"
          value={values.search}
          onChange={(search) => {
            onChange({ ...values, search });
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
    </>
  );
}
