import { useState, type MouseEvent } from 'react';
import type { InspectionStandard } from '@loomtiq/contracts';
import { EmptyState, PlanTableCard, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { samplingRuleText } from './sampling-words';
import { isSearchedStandard, methodText, testTexts } from './standard-words';

export interface StandardsTableProps {
  standards: readonly InspectionStandard[];
  selectedCode: string;
  onSelect: (standard: InspectionStandard, event: MouseEvent<HTMLButtonElement>) => void;
}

function StandardRow({
  standard,
  isSelected,
  onSelect,
}: Pick<StandardsTableProps, 'onSelect'> & { standard: InspectionStandard; isSelected: boolean }) {
  const t = useMessages();
  return (
    <tr aria-selected={isSelected ? true : undefined}>
      <td>
        <button
          type="button"
          className="lq-code-link"
          onClick={(event) => onSelect(standard, event)}
        >
          {standard.label}
        </button>
      </td>
      <td>{testTexts(standard).join(', ')}</td>
      <td>{samplingRuleText(standard, t)}</td>
      <td>{methodText(standard, t)}</td>
      <td>{t('quality.standards.version', { version: standard.version })}</td>
    </tr>
  );
}

/** One row for each standard, narrowed by the search. The name opens the standard beside the table. */
export function StandardsTable({ standards, selectedCode, onSelect }: StandardsTableProps) {
  const t = useMessages();
  const [search, setSearch] = useState('');
  const shown = standards.filter((standard) => isSearchedStandard(standard, search, t));
  return (
    <PlanTableCard
      label={t('quality.standards.title')}
      toolbar={
        <TextField
          labelKey="quality.standards.search"
          name="search"
          filter
          value={search}
          onChange={setSearch}
        />
      }
    >
      {shown.length === 0 ? (
        <EmptyState
          kind="no-match"
          titleKey="quality.standards.noMatch"
          actionKey="list.clearFilters"
          onAction={() => setSearch('')}
        />
      ) : (
        <table className="lq-plan-table" aria-label={t('quality.standards.title')}>
          <thead>
            <tr>
              <th scope="col">{t('quality.standards.column.standard')}</th>
              <th scope="col">{t('quality.standards.tests')}</th>
              <th scope="col">{t('quality.standards.sampling')}</th>
              <th scope="col">{t('quality.standards.method')}</th>
              <th scope="col">{t('quality.standards.column.version')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((standard) => (
              <StandardRow
                key={standard.code}
                standard={standard}
                isSelected={standard.code === selectedCode}
                onSelect={onSelect}
              />
            ))}
          </tbody>
        </table>
      )}
    </PlanTableCard>
  );
}
