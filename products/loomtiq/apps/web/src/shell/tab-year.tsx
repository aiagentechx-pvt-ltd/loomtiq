import type { FinancialYear } from '@loomtiq/contracts';
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useEffectEvent, useState } from 'react';
import { useMessages, type YearSwitcherProps } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../session/menu';
import { REFERENCE_DATA_STALE_MS } from '../session/query-client';
import { useSession } from '../session/session';
import { readTabYear, writeTabYear, type HeldYear } from '../session/tab-year';
import { resolveYear } from './year';

/** The reader loads on demand, so the contract's full zod stays off the sign-in path. */
export async function readYears() {
  const reader = await import('../session/financial-years');
  return reader.readFinancialYears();
}

/**
 * The tab's financial year: the company's years for the tab's branch, the year the tab holds, the
 * header chip's props and its toasts. No years, or a failed read, gives no chip.
 */
export function useTabYear(): {
  year: YearSwitcherProps | undefined;
  current: FinancialYear | null;
} {
  const t = useMessages();
  const session = useSession();
  const branchId = session.menu?.activeBranchId ?? null;
  const query = useQuery({
    queryKey: ['auth', 'financial-years', branchId],
    queryFn: readYears,
    // A supplier is refused the read, and the route does not exist for it.
    enabled: session.status === 'ready' && branchId !== null && !session.menu?.user.party,
    staleTime: REFERENCE_DATA_STALE_MS,
    refetchOnWindowFocus: false,
  });
  const [held, setHeld] = useState<HeldYear | null>(() => readTabYear());
  const [switched, setSwitched] = useState<YearSwitcherProps['switched']>(null);
  const years = query.data ?? [];
  const resolved = resolveYear(years, held);

  const keep = (year: FinancialYear) => {
    const next = { id: year.id, open: year.state === 'open' };
    writeTabYear(next);
    setHeld(next);
  };

  // The tab keeps the year it starts in, and moves off one that closed, saying so.
  const follow = useEffectEvent(() => {
    if (!resolved || held?.id === resolved.year.id) {
      return;
    }
    const { year, moved } = resolved;
    keep(year);
    if (moved) {
      setSwitched((last) => ({
        key: (last?.key ?? 0) + 1,
        year: year.label,
        fromId: null,
        notice: t('shell.year.moved', { from: moved.label, year: year.label }),
      }));
    }
  });
  const resolvedId = resolved?.year.id ?? null;
  useEffect(() => {
    follow();
  }, [resolvedId, held?.id]);

  if (!resolved) {
    return { year: undefined, current: null };
  }
  const choose = (yearId: string) => {
    const target = years.find((year) => year.id === yearId);
    if (!target) {
      return;
    }
    const fromId = resolved.year.id;
    keep(target);
    setSwitched((last) => ({ key: (last?.key ?? 0) + 1, year: target.label, fromId }));
  };
  return {
    year: {
      years: years.map((year) => ({
        id: year.id,
        label: year.label,
        closed: year.state === 'closed',
      })),
      currentId: resolved.year.id,
      onChange: choose,
      switched,
    },
    current: resolved.year,
  };
}

interface ScreenYear {
  /** The tab's year, for a list or report screen's `fiscalYearId` filter. Null with no years. */
  year: FinancialYear | null;
  /** The screen filters by year and the year is closed: it lists and reports, and does not write. */
  viewOnly: boolean;
}

const ScreenYearContext = createContext<ScreenYear>({ year: null, viewOnly: false });

export const ScreenYearProvider = ScreenYearContext.Provider;

export function useScreenYear(): ScreenYear {
  return useContext(ScreenYearContext);
}

const writes = new Set(['save', 'edit', 'cancel']);

/**
 * The menu grants a screen works with. On a screen that filters by year (`yearFiltered` on its
 * route), in a closed year, save, edit and cancel are not granted, so the screen hides them. The API
 * still refuses a posting into a closed period, whatever the screen shows.
 */
export function useScreenGrants(): MenuResponse['menus'] {
  const session = useSession();
  const { viewOnly } = useScreenYear();
  const menus = session.menu?.menus ?? [];
  if (!viewOnly) {
    return menus;
  }
  return menus.map((grant) => ({
    ...grant,
    actions: grant.actions.filter((action) => !writes.has(action)),
  }));
}
