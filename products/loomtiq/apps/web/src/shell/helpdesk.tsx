import { useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useRef, useState, type ReactNode } from 'react';
import { useNavigate } from 'react-router';
import {
  HelpdeskMenuButton,
  useMessages,
  type HelpMenu,
  type HelpdeskMenuItem,
  type MessageKey,
  type StatusBarProps,
} from '@loomtiq/ui/shell';
import { allows, type WebRoute } from '../modules/registry';
import type { MenuResponse } from '../session/menu';

const HelpdeskPanel = lazy(() => import('./helpdesk-chunk'));

/** The My tickets list. */
export const MY_TICKETS_PATH = '/helpdesk/tickets';

/** A menu module's name, from the labels the navigation already uses. Unknown ones show their id. */
const MODULE_LABELS: Readonly<Record<string, MessageKey>> = {
  'master-data': 'nav.masterData',
  access: 'nav.administration',
  workforce: 'nav.workforce',
  finance: 'nav.finance',
  sales: 'nav.sales',
  purchasing: 'nav.purchasing',
  production: 'nav.production',
  packing: 'nav.packing',
  quality: 'nav.quality',
  processing: 'nav.processing',
  inventory: 'nav.inventory',
  logistics: 'nav.logistics',
  reporting: 'nav.reporting',
  integration: 'integration.crumb',
  support: 'support.views',
};

/** The modules a ticket can be about: those the person holds any screen in, in menu order. */
export function supportModules(
  menu: MenuResponse,
  t: (key: MessageKey) => string,
): { id: string; label: string }[] {
  const ids = [
    ...new Set(menu.menus.filter((grant) => grant.actions.length > 0).map((grant) => grant.module)),
  ];
  return ids.map((id) => {
    const key = MODULE_LABELS[id];
    return { id, label: key ? t(key) : id };
  });
}

/** The helpdesk entries of a person, with the count of open tickets once it has been read. */
function helpdeskItems(
  t: ReturnType<typeof useMessages>,
  canView: boolean,
  openTickets: number | undefined,
): HelpdeskMenuItem[] {
  const raise = { key: 'raise', label: t('support.view.raise') };
  if (!canView) {
    return [raise];
  }
  const mine = { key: 'mine', label: t('support.view.mine') };
  if (openTickets === undefined) {
    return [raise, mine];
  }
  const countLabel = t('support.myTicketsOpen', { count: openTickets });
  return [raise, { ...mine, count: openTickets, countLabel }];
}

function RaisePanel({
  menu,
  route,
  open,
  onClose,
}: {
  menu: MenuResponse;
  route: WebRoute | undefined;
  open: boolean;
  onClose: () => void;
}) {
  const t = useMessages();
  const navigate = useNavigate();
  const queries = useQueryClient();
  const modules = supportModules(menu, t);
  const current = route?.permission.split('.')[0];
  return (
    <Suspense fallback={null}>
      <HelpdeskPanel
        open={open}
        modules={modules}
        defaultModule={modules.some((item) => item.id === current) ? current : undefined}
        onClose={onClose}
        onRaised={() => {
          // The menu's count and the My Home tickets widget read again.
          void queries.invalidateQueries({ queryKey: ['support', 'tickets'] });
        }}
        myTickets={
          allows(menu, 'support.tickets.view')
            ? { href: MY_TICKETS_PATH, open: () => void navigate(MY_TICKETS_PATH) }
            : undefined
        }
      />
    </Suspense>
  );
}

export interface Helpdesk {
  /** The entries for the shell's Help, and for the status bar's Helpdesk button. */
  help: HelpMenu;
  /** The raise-a-ticket panel. Draw it once, beside the shell. */
  panel: ReactNode;
}

/**
 * The helpdesk of someone who may raise a ticket (`support.tickets.save`), and undefined for
 * anyone else and before the menu is known.
 */
export function useHelpdesk(
  menu: MenuResponse | null,
  route: WebRoute | undefined,
): Helpdesk | undefined {
  const t = useMessages();
  const navigate = useNavigate();
  const openedFrom = useRef<HTMLElement | null>(null);
  const [menuOpened, setMenuOpened] = useState(false);
  const [panelLoaded, setPanelLoaded] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const canView = menu !== null && allows(menu, 'support.tickets.view');
  const count = useQuery({
    queryKey: ['support', 'tickets', 'open-count', menu?.user.id, menu?.activeBranchId],
    queryFn: async () => (await import('./helpdesk-chunk')).readOpenTicketCount(),
    // Read when the menu first opens, not on every page.
    enabled: canView && menuOpened,
  });
  if (!menu || !allows(menu, 'support.tickets.save')) {
    return undefined;
  }
  const help: HelpMenu = {
    items: helpdeskItems(t, canView, count.data),
    onOpenChange: (open) => {
      if (!open) {
        return;
      }
      if (menuOpened) {
        void count.refetch();
      }
      setMenuOpened(true);
    },
    onChoose: (key, opener) => {
      if (key === 'mine') {
        void navigate(MY_TICKETS_PATH);
        return;
      }
      openedFrom.current = opener;
      setPanelLoaded(true);
      setPanelOpen(true);
    },
  };
  const closePanel = () => {
    setPanelOpen(false);
    openedFrom.current?.focus();
  };
  const panel = panelLoaded ? (
    <RaisePanel menu={menu} route={route} open={panelOpen} onClose={closePanel} />
  ) : null;
  return { help, panel };
}

/** The status bar with the Helpdesk menu. Without a helpdesk it stays as it was, which may be none. */
export function withHelpdesk(
  base: StatusBarProps | undefined,
  helpdesk: Helpdesk | undefined,
): StatusBarProps | undefined {
  return helpdesk ? { ...base, helpdesk: <HelpdeskMenuButton {...helpdesk.help} /> } : base;
}
