import { useQuery, useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import {
  HelpdeskMenuButton,
  useMessages,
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

function Helpdesk({ menu, route }: { menu: MenuResponse; route: WebRoute | undefined }) {
  const t = useMessages();
  const navigate = useNavigate();
  const queries = useQueryClient();
  const button = useRef<HTMLButtonElement>(null);
  const [menuOpened, setMenuOpened] = useState(false);
  const [panelLoaded, setPanelLoaded] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const canView = allows(menu, 'support.tickets.view');
  const count = useQuery({
    queryKey: ['support', 'tickets', 'open-count', menu.user.id, menu.activeBranchId],
    queryFn: async () => (await import('./helpdesk-chunk')).readOpenTicketCount(),
    // Read when the menu first opens, not on every page.
    enabled: canView && menuOpened,
  });
  const modules = supportModules(menu, t);
  const current = route?.permission.split('.')[0];
  const items: HelpdeskMenuItem[] = [
    { key: 'raise', label: t('support.view.raise') },
    ...(canView
      ? [
          {
            key: 'mine',
            label: t('support.view.mine'),
            ...(count.data === undefined
              ? {}
              : {
                  count: count.data,
                  countLabel: t('support.myTicketsOpen', { count: count.data }),
                }),
          },
        ]
      : []),
  ];

  return (
    <>
      <HelpdeskMenuButton
        items={items}
        buttonRef={button}
        onOpenChange={(open) => {
          if (open) {
            if (menuOpened) {
              void count.refetch();
            }
            setMenuOpened(true);
          }
        }}
        onChoose={(key) => {
          if (key === 'mine') {
            void navigate(MY_TICKETS_PATH);
            return;
          }
          setPanelLoaded(true);
          setPanelOpen(true);
        }}
      />
      {panelLoaded ? (
        <Suspense fallback={null}>
          <HelpdeskPanel
            open={panelOpen}
            modules={modules}
            defaultModule={modules.some((item) => item.id === current) ? current : undefined}
            onClose={() => {
              setPanelOpen(false);
              button.current?.focus();
            }}
            onRaised={() => {
              // The menu's count and the My Home tickets widget read again.
              void queries.invalidateQueries({ queryKey: ['support', 'tickets'] });
            }}
            myTickets={
              canView
                ? { href: MY_TICKETS_PATH, open: () => void navigate(MY_TICKETS_PATH) }
                : undefined
            }
          />
        </Suspense>
      ) : null}
    </>
  );
}

/**
 * The status bar with the Helpdesk menu, for someone who may raise a ticket
 * (`support.tickets.save`). Anyone else gets the status bar as it was, which may be none.
 */
export function withHelpdesk(
  base: StatusBarProps | undefined,
  menu: MenuResponse,
  route: WebRoute | undefined,
): StatusBarProps | undefined {
  if (!allows(menu, 'support.tickets.save')) {
    return base;
  }
  return { ...base, helpdesk: <Helpdesk menu={menu} route={route} /> };
}
