import { inspectionKinds, type WorklistRow } from '@loomtiq/contracts';
import { ChipTabs, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

type InspectionKind = WorklistRow['kind'];

export interface WorklistFilterValues {
  search: string;
  /** An empty string means every kind. */
  kind: InspectionKind | '';
}

const allKindsTab = 'all';

type KindTab = typeof allKindsTab | InspectionKind;

function kindFilterOf(tab: KindTab): InspectionKind | '' {
  return tab === allKindsTab ? '' : tab;
}

export const noWorklistFilters: WorklistFilterValues = { search: '', kind: '' };

export interface WorklistFiltersProps {
  values: WorklistFilterValues;
  onChange: (values: WorklistFilterValues) => void;
}

/** The kind chips with the search box beside them, as the mockup has it. */
export function WorklistFilters({ values, onChange }: WorklistFiltersProps) {
  const t = useMessages();
  const tabs: { key: KindTab; label: string }[] = [
    { key: allKindsTab, label: t('quality.filter.all') },
    ...inspectionKinds.map((kind) => ({ key: kind, label: t(`quality.kind.${kind}`) })),
  ];
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 12 }}>
      <ChipTabs
        aria-label={t('quality.filter.kindTabs')}
        active={values.kind === '' ? allKindsTab : values.kind}
        items={tabs}
        onChange={(tab) => {
          onChange({ ...values, kind: kindFilterOf(tab) });
        }}
      />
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
    </div>
  );
}
