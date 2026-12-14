import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import {
  QuickAccess,
  RecentBody,
  PeriodsBody,
  TicketsBody,
  type HomeWidget,
} from '@loomtiq/ui/shell';
import { useMemo } from 'react';
import { routeHref, type WebRoute } from '../modules/registry';
import { REFERENCE_DATA_STALE_MS } from '../session/query-client';
import { readRecent } from '../session/recent';
import { useSession } from '../session/session';
import { usePreference } from './home-preferences';
import {
  quickAccessAvailable,
  quickAccessLimit,
  quickAccessPlaced,
  routeForScreen,
} from './quick-access';
import { periodRows } from './periods-view';
import { recentRows } from './recent-view';
import { readYears, useScreenYear } from './tab-year';
import { defaultYear } from './year';

/** The reader loads on demand, so the contract's full zod stays off the sign-in path. */
export async function readWorkingContext() {
  const reader = await import('../session/working-context');
  return reader.readWorkingContext();
}

/** `GET /auth/context` for the active branch: My Home's greeting. */
export function useWorkingContext() {
  const session = useSession();
  const ready = session.status === 'ready' && session.menu !== null;
  return useQuery({
    queryKey: ['auth', 'context', session.menu?.activeBranchId ?? null],
    queryFn: readWorkingContext,
    enabled: ready,
    staleTime: REFERENCE_DATA_STALE_MS,
    refetchOnWindowFocus: false,
  });
}

function quickAccessWidget(routes: readonly WebRoute[]) {
  return function QuickAccessWidget() {
    const session = useSession();
    const navigate = useNavigate();
    const menu = session.menu;
    const prefs = usePreference(menu ? `${menu.user.tenantId}:${menu.user.id}` : null, 'quickAccess');
    const available = useMemo(() => (menu ? quickAccessAvailable(menu, routes) : []), [menu]);
    if (!menu || prefs.value === undefined) {
      return null;
    }
    if (!prefs.editable) {
      // The widget frame's boundary shows "Did not load" with Try again.
      throw new Error('quick access: preferences did not load');
    }
    return (
      <QuickAccess
        placed={quickAccessPlaced(prefs.value, available)}
        available={available}
        limit={quickAccessLimit}
        onOpen={(key) => {
          const target = routeForScreen(key, routes);
          if (target) {
            void navigate(`/${routeHref(target)}`);
          }
        }}
        onChange={(keys) => {
          // A failed save puts the tiles back; My Home's own toast covers layout saves only.
          void prefs.save(keys).catch(() => undefined);
        }}
      />
    );
  };
}

function recentWidget(routes: readonly WebRoute[]) {
  return function RecentWidget() {
    const session = useSession();
    const navigate = useNavigate();
    const menu = session.menu;
    const userKey = menu ? `${menu.user.tenantId}:${menu.user.id}` : null;
    // Read once per visit to My Home: opening a screen leaves this page, so the list cannot go stale here.
    const items = useMemo(() => (userKey ? readRecent(userKey) : []), [userKey]);
    if (!menu) {
      return null;
    }
    return (
      <RecentBody items={recentRows(items, menu, routes)} onOpen={(href) => void navigate(href)} />
    );
  };
}

/** My Home shows the newest few; the tickets screen has the rest. */
const TICKETS_SHOWN = 5;

function MyTicketsWidget() {
  const session = useSession();
  const menu = session.menu;
  const tickets = useQuery({
    queryKey: ['support', 'tickets', 'mine', menu?.user.id ?? null, menu?.activeBranchId ?? null],
    queryFn: async () => (await import('../session/my-tickets')).readMyTickets(),
    enabled: menu !== null,
  });
  if (tickets.isLoadingError) {
    // The widget's boundary shows "Did not load"; Try again remounts this and reads again.
    // A later refresh that fails keeps the rows already shown.
    throw tickets.error;
  }
  return <TicketsBody tickets={tickets.data?.slice(0, TICKETS_SHOWN)} />;
}

/** The tab's year's periods. It shares the header year menu's read and shows the year that menu holds. */
function PeriodsWidget() {
  const session = useSession();
  const { year } = useScreenYear();
  const branchId = session.menu?.activeBranchId ?? null;
  const years = useQuery({
    queryKey: ['auth', 'financial-years', branchId],
    queryFn: readYears,
    enabled: session.status === 'ready' && branchId !== null,
    staleTime: REFERENCE_DATA_STALE_MS,
    refetchOnWindowFocus: false,
  });
  if (branchId === null) {
    return <PeriodsBody periods={[]} />;
  }
  if (years.isLoadingError) {
    // The widget's boundary shows "Did not load"; Try again remounts this and reads again.
    throw years.error;
  }
  if (years.data === undefined) {
    return <PeriodsBody periods={undefined} />;
  }
  const { periods, currentId } = periodRows(year ?? defaultYear(years.data) ?? null);
  return <PeriodsBody periods={periods} currentId={currentId} />;
}

/** The widgets My Home can place, in registry order. Call once per `routes` so each keeps its identity. */
export function homeWidgets(routes: readonly WebRoute[]): readonly HomeWidget[] {
  return [
    {
      id: 'quick-access',
      labelKey: 'shell.home.quickAccess',
      screenKey: null,
      defaultSpan: 5,
      component: quickAccessWidget(routes),
    },
    {
      id: 'recent',
      labelKey: 'shell.home.recent',
      screenKey: null,
      defaultSpan: 5,
      flush: true,
      component: recentWidget(routes),
    },
    {
      id: 'my-tickets',
      labelKey: 'shell.home.tickets',
      // The list is read with the view action; raising alone does not allow it.
      screenKey: 'support.tickets.view',
      defaultSpan: 5,
      flush: true,
      component: MyTicketsWidget,
    },
    {
      id: 'periods',
      labelKey: 'shell.home.periods',
      screenKey: null,
      defaultSpan: 5,
      flush: true,
      component: PeriodsWidget,
    },
  ];
}
