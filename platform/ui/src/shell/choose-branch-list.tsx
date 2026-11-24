import { Button } from 'antd';
import { useMemo, useState } from 'react';
import { useMessages } from '../provider/use-ui';
import { BranchCard } from './choose-branch-card';
import type { ChooseBranchOption } from './choose-branch-page';
import { BranchSearch } from './choose-branch-search';
import './shell.css';

interface ChooseBranchListProps {
  branches: readonly ChooseBranchOption[];
  /** At this many branches or more the list gets a search field. */
  searchFrom: number;
  /** The branch being opened. Every card is disabled meanwhile. */
  opening: string | null;
  onOpen: (branchId: string) => void;
}

function matches(branch: ChooseBranchOption, query: string): boolean {
  const needle = query.trim().toLocaleLowerCase();
  return (
    needle === '' ||
    branch.name.toLocaleLowerCase().includes(needle) ||
    branch.code.toLocaleLowerCase().includes(needle)
  );
}

/** The branch cards, with a search field once the list is long. */
export function ChooseBranchList({ branches, searchFrom, opening, onOpen }: ChooseBranchListProps) {
  const t = useMessages();
  const [query, setQuery] = useState('');
  const busy = opening !== null;
  const searchable = branches.length >= searchFrom;
  const shown = useMemo(
    () => (searchable ? branches.filter((branch) => matches(branch, query)) : branches),
    [branches, query, searchable],
  );
  const legend =
    searchable && query.trim() !== ''
      ? t('shell.chooseBranch.legend.filtered', { shown: shown.length, total: branches.length })
      : t('shell.chooseBranch.legend');

  return (
    <>
      {searchable ? <BranchSearch query={query} disabled={busy} onChange={setQuery} /> : null}
      <fieldset className="lq-choose-branch-group" disabled={busy}>
        <legend className="lq-choose-branch-legend">{legend}</legend>
        {shown.length > 0 ? (
          <div className="lq-branch-cards">
            {shown.map((branch) => (
              <BranchCard
                key={branch.id}
                branch={branch}
                disabled={busy}
                opening={opening === branch.id}
                onOpen={() => onOpen(branch.id)}
              />
            ))}
          </div>
        ) : (
          <div className="lq-choose-branch-empty" role="status">
            <strong>{t('shell.chooseBranch.noMatch.title', { query: query.trim() })}</strong>
            <span>{t('shell.chooseBranch.noMatch.description')}</span>
            <Button onClick={() => setQuery('')}>{t('shell.chooseBranch.noMatch.clear')}</Button>
          </div>
        )}
      </fieldset>
    </>
  );
}
