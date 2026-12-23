import { inspectionKinds, type WorklistRow } from '@loomtiq/contracts';
import { ChipTabs, TextField } from '@loomtiq/ui/form';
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

const allKindsTab = 'all';

type KindTab = typeof allKindsTab | InspectionKind;

function kindFilterOf(tab: KindTab): InspectionKind | '' {
  return tab === allKindsTab ? '' : tab;
}

export const noWorklistFilters: WorklistFilterValues = { search: '', kind: '', standardCode: '' };

export interface WorklistFiltersProps {
  values: WorklistFilterValues;
  onChange: (values: WorklistFilterValues) => void;
  /** The standards to offer as chips; none, and the row is left out. */
  standards: readonly StandardChoice[];
}

/** The kind chips and the standard chips, with the search box beside them, as the mockup has it. */
export function WorklistFilters({ values, onChange, standards }: WorklistFiltersProps) {
  const t = useMessages();
  const tabs: { key: KindTab; label: string }[] = [
    { key: allKindsTab, label: t('quality.filter.all') },
    ...inspectionKinds.map((kind) => ({ key: kind, label: t(`quality.kind.${kind}`) })),
  ];
  const standardTabs = [
    { key: '', label: t('quality.filter.all') },
    ...standards.map(({ code, label }) => ({ key: code, label })),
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
    </div>
  );
}
