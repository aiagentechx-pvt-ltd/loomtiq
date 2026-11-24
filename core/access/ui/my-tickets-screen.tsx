import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import {
  Button,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  StatusChip,
  Tabs,
} from '@loomtiq/ui/form';
import { PageFrame, useBranchClock, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { CATEGORY_KEY, STATUS } from './support-labels';
import type { SupportApi, Ticket } from './support-api';

const PAGE_SIZE = 25;
const EXCERPT = 80;

/** The breadcrumb both Helpdesk screens start from. */
export const myTicketsCrumbs: Crumb[] = [
  { labelKey: 'support.helpdesk' },
  { labelKey: 'support.view.mine' },
];

type View = 'open' | 'all';

type Load =
  | { kind: 'loading'; rows: Ticket[]; total: number }
  | { kind: 'failed'; code: string | null }
  | { kind: 'ready'; rows: Ticket[]; total: number };

export interface MyTicketsScreenProps {
  api: SupportApi;
  /** The ticket's own page, for its link. */
  ticketHref: (id: string) => string;
  /** Opens a ticket inside the app, without loading the page again. */
  onOpen: (id: string) => void;
}

/**
 * A plain click opens the ticket in the app; a click with a modifier, or a middle click, is left
 * to the browser, so "open in a new tab" still works.
 */
export function inAppClick(event: MouseEvent<HTMLAnchorElement>, open: () => void): void {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
    return;
  }
  event.preventDefault();
  open();
}

function excerpt(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  return flat.length > EXCERPT ? `${flat.slice(0, EXCERPT - 1).trimEnd()}…` : flat;
}

/**
 * The person's own tickets (`scope=mine`), newest first. "Open" asks the server for
 * `status=open`; "All" for every status. The search filters only the rows already loaded: the
 * contract has no text search.
 */
export function MyTicketsScreen({ api, ticketHref, onOpen }: MyTicketsScreenProps) {
  const t = useMessages();
  const clock = useBranchClock();
  const [view, setView] = useState<View>('open');
  const [page, setPage] = useState(1);
  const [query, setQuery] = useState('');
  const [load, setLoad] = useState<Load>({ kind: 'loading', rows: [], total: 0 });
  const request = useRef(0);

  const read = useCallback(async () => {
    request.current += 1;
    const mine = request.current;
    setLoad((current) =>
      current.kind === 'failed'
        ? { kind: 'loading', rows: [], total: 0 }
        : { kind: 'loading', rows: current.rows, total: current.total },
    );
    try {
      const result = await api.listTickets({
        scope: 'mine',
        status: view === 'open' ? 'open' : undefined,
        page,
        pageSize: PAGE_SIZE,
      });
      // A late answer to an earlier tab or page is dropped.
      if (mine !== request.current) {
        return;
      }
      setLoad(
        result.ok
          ? { kind: 'ready', rows: result.data.rows, total: result.data.total }
          : { kind: 'failed', code: result.failure.code },
      );
    } catch {
      if (mine === request.current) {
        setLoad({ kind: 'failed', code: null });
      }
    }
  }, [api, view, page]);

  useEffect(() => {
    void read();
  }, [read]);

  const needle = query.trim().toLocaleLowerCase();
  const matches = (ticket: Ticket) =>
    [
      ticket.number,
      ticket.description,
      ticket.moduleLabel,
      t(CATEGORY_KEY[ticket.category]),
      t(STATUS[ticket.status].key),
    ].some((text) => text.toLocaleLowerCase().includes(needle));
  const rows = load.kind === 'failed' ? [] : load.rows;
  const shown = needle === '' ? rows : rows.filter(matches);
  const total = load.kind === 'failed' ? 0 : load.total;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const firstRead = load.kind === 'loading' && rows.length === 0;

  let body;
  if (load.kind === 'failed') {
    body = (
      <ErrorState
        titleKey={load.code ? 'support.loadFailedCode' : 'support.loadFailed'}
        titleVars={load.code ? { code: load.code } : undefined}
        onRetry={() => void read()}
      />
    );
  } else if (firstRead) {
    body = <LoadingState />;
  } else if (load.kind === 'ready' && total === 0) {
    body = (
      <EmptyState kind="all-done" titleKey={view === 'open' ? 'support.mine.noneOpen' : 'support.mine.none'} />
    );
  } else if (shown.length === 0) {
    body = (
      <div>
        <p role="status">{t('support.mine.noMatch', { query: query.trim() })}</p>
        <Button kind="link" onClick={() => setQuery('')}>
          {t('support.mine.clear')}
        </Button>
      </div>
    );
  } else {
    body = (
      <>
        {needle === '' ? null : (
          <p role="status" className="lq-frame-sr">
            {t('support.mine.matches', { count: shown.length, shown: rows.length })}
          </p>
        )}
        <table aria-busy={load.kind === 'loading'} aria-label={t('support.view.mine')}>
          <thead>
            <tr>
              <th scope="col">{t('support.column.number')}</th>
              <th scope="col">{t('support.field.description')}</th>
              <th scope="col">{t('support.field.module')}</th>
              <th scope="col">{t('support.column.status')}</th>
              <th scope="col">{t('support.mine.updatedAt')}</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((ticket) => (
              <tr key={ticket.id}>
                <th scope="row">
                  <a
                    href={ticketHref(ticket.id)}
                    onClick={(event) => inAppClick(event, () => onOpen(ticket.id))}
                  >
                    {ticket.number}
                  </a>
                </th>
                <td>{excerpt(ticket.description)}</td>
                <td>{ticket.moduleLabel}</td>
                <td>
                  <StatusChip tone={STATUS[ticket.status].tone}>
                    {t(STATUS[ticket.status].key)}
                  </StatusChip>
                </td>
                <td>
                  <time dateTime={ticket.updatedAt}>{clock.formatDateTime(ticket.updatedAt)}</time>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </>
    );
  }

  return (
    <PageFrame crumbs={myTicketsCrumbs} titleKey="support.view.mine">
      <Tabs
        aria-label={t('support.mine.views')}
        items={[
          { key: 'open', label: t('support.mine.tab.open') },
          { key: 'all', label: t('support.mine.tab.all') },
        ]}
        active={view}
        onChange={(key) => {
          setView(key === 'all' ? 'all' : 'open');
          setPage(1);
        }}
      />
      <div>
        <label>
          {t('support.mine.search')}
          <Input aria-label={t('support.mine.search')} value={query} onChange={setQuery} />
        </label>
        <p>{t('support.mine.searchHint')}</p>
      </div>
      {body}
      {pages > 1 && load.kind !== 'failed' ? (
        <nav aria-label={t('support.mine.pages')}>
          <Button disabled={page <= 1} onClick={() => setPage(page - 1)}>
            {t('support.mine.previous')}
          </Button>
          <span>{t('support.mine.page', { page, pages })}</span>
          <Button disabled={page >= pages} onClick={() => setPage(page + 1)}>
            {t('support.mine.next')}
          </Button>
        </nav>
      ) : null}
    </PageFrame>
  );
}
