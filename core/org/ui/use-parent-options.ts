import { useCallback, useState } from 'react';
import {
  parentLevelOf,
  type ParentOptionLevel,
  type UnitLevel,
  type UnitParentOption,
} from '@loomtiq/contracts';
import { usePagedLoad } from '@loomtiq/ui/form';
import type { UnitApi } from './unit-api';

interface ParentOptionsInput {
  api: UnitApi;
  /** The level of the unit being placed. Null reads nothing: a company has no parent. */
  level: ParentOptionLevel | null;
  /** The business date the parents are read as of, YYYY-MM-DD. */
  date: string;
  /** Narrows the parents to one company, inside the query so a page is never short. */
  companyId?: string;
  /** A parent that is never listed, such as the one a unit already sits under. */
  excludeId?: string;
}

interface Typed {
  scope: string;
  search: string;
  picked: UnitParentOption | undefined;
}

/**
 * The parents a unit can be placed under, one page at a time. A change of level, date or
 * company starts again with no search and no pick. The picked parent is kept across searches
 * and across pages, so a search that leaves it out does not unchoose it.
 */
export function useParentOptions({ api, level, date, companyId, excludeId }: ParentOptionsInput) {
  const scope = [level, date, companyId].join('|');
  const [typed, setTyped] = useState<Typed>({ scope, search: '', picked: undefined });
  const { search, picked } = typed.scope === scope ? typed : { search: '', picked: undefined };

  const fetchPage = useCallback(
    async (pageToken: string | undefined) => {
      if (level === null) {
        return { rows: [], nextPageToken: null };
      }
      return api.parentOptions(level, date, {
        ...(companyId ? { companyId } : {}),
        ...(search ? { search } : {}),
        ...(pageToken ? { pageToken } : {}),
      });
    },
    [api, level, date, companyId, search],
  );
  const { state, loadMore } = usePagedLoad(fetchPage);

  const loaded = state.kind === 'ready' ? state.rows : [];
  const rows = [...new Map(loaded.map((row) => [row.id, row])).values()].filter(
    (row) => row.id !== excludeId,
  );
  const options = (
    picked && !rows.some((row) => row.id === picked.id) ? [picked, ...rows] : rows
  ).map((row) => ({ value: row.id, label: `${row.code} · ${row.name}` }));
  const parentLevel: UnitLevel | null = level === null ? null : parentLevelOf(level);

  return {
    options,
    picked,
    parentLevel,
    isLoading: state.kind === 'loading' || (state.kind === 'ready' && state.isLoadingMore),
    hasMore: state.kind === 'ready' && state.nextPageToken !== null,
    /** Nothing can be chosen: the read failed, or no parent exists and no search is typed. */
    isEmpty:
      search === '' && (state.kind === 'failed' || (state.kind === 'ready' && rows.length === 0)),
    pick: (parentId: string) => {
      const row = rows.find((candidate) => candidate.id === parentId);
      setTyped((current) => {
        const kept = current.scope === scope ? current : { scope, search: '', picked: undefined };
        return { ...kept, picked: row ?? (kept.picked?.id === parentId ? kept.picked : undefined) };
      });
    },
    search: (text: string) => {
      setTyped((current) => ({
        scope,
        search: text.trim(),
        picked: current.scope === scope ? current.picked : undefined,
      }));
    },
    loadMore,
  };
}
