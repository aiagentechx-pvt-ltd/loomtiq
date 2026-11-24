import { useCallback, useEffect, useRef, useState } from 'react';
import { ErrorState, LoadingState, StatusChip } from '@loomtiq/ui/form';
import { PageFrame, useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { inAppClick, myTicketsCrumbs } from './my-tickets-screen';
import { CATEGORY_KEY, PRIORITY, STATUS, statusKey, useSizeLabel } from './support-labels';
import { ticketAttachmentHref, type SupportApi, type Ticket } from './support-api';

type Load =
  | { kind: 'loading' }
  | { kind: 'not-found' }
  | { kind: 'failed'; code: string | null }
  | { kind: 'ready'; ticket: Ticket };

export interface TicketDetailScreenProps {
  api: SupportApi;
  ticketId: string;
  /** The My tickets list, for the way back. */
  listHref: string;
  onBack: () => void;
}

/**
 * One of the person's own tickets (`GET /support/tickets/:id`), read only. A ticket
 * that is not theirs answers `WRITE-002`, which shows as not found so its existence is not revealed.
 * Replying, reopening and accepting a resolution are not built.
 */
export function TicketDetailScreen({ api, ticketId, listHref, onBack }: TicketDetailScreenProps) {
  const t = useMessages();
  const clock = useBranchClock();
  const sizeLabel = useSizeLabel();
  const [load, setLoad] = useState<Load>({ kind: 'loading' });
  const request = useRef(0);
  const content = useRef<HTMLElement>(null);

  const read = useCallback(async () => {
    request.current += 1;
    const mine = request.current;
    setLoad({ kind: 'loading' });
    try {
      const result = await api.getTicket(ticketId);
      if (mine !== request.current) {
        return;
      }
      if (result.ok) {
        setLoad({ kind: 'ready', ticket: result.data });
      } else if (result.failure.code === 'WRITE-002') {
        setLoad({ kind: 'not-found' });
      } else {
        setLoad({ kind: 'failed', code: result.failure.code });
      }
    } catch {
      if (mine === request.current) {
        setLoad({ kind: 'failed', code: null });
      }
    }
  }, [api, ticketId]);

  useEffect(() => {
    void read();
  }, [read]);

  // The link that opened the ticket is gone, so focus would fall to the page. Bring it to the
  // ticket, or to the not-found message, once it is there.
  const settled = load.kind === 'ready' || load.kind === 'not-found';
  useEffect(() => {
    if (settled && (document.activeElement === document.body || !document.activeElement)) {
      content.current?.focus();
    }
  }, [settled]);

  const back = (
    <p>
      <a href={listHref} onClick={(event) => inAppClick(event, onBack)}>
        {t('support.mine.back')}
      </a>
    </p>
  );

  if (load.kind === 'loading' || load.kind === 'failed') {
    return (
      <PageFrame crumbs={myTicketsCrumbs} titleKey="support.detailTitle">
        {back}
        {load.kind === 'loading' ? (
          <LoadingState />
        ) : (
          <ErrorState
            titleKey={load.code ? 'support.mine.loadFailedCode' : 'support.mine.loadFailed'}
            titleVars={load.code ? { code: load.code } : undefined}
            onRetry={() => void read()}
          />
        )}
      </PageFrame>
    );
  }

  if (load.kind === 'not-found') {
    return (
      <PageFrame crumbs={myTicketsCrumbs} titleKey="support.mine.notFound.title">
        <section ref={content} tabIndex={-1} aria-label={t('support.mine.notFound.title')}>
          <p>{t('support.mine.notFound.body')}</p>
          {back}
        </section>
      </PageFrame>
    );
  }

  const { ticket } = load;
  const history = [...ticket.history].sort((a, b) => a.at.localeCompare(b.at));
  return (
    <PageFrame
      crumbs={[...myTicketsCrumbs, { label: ticket.number }]}
      titleKey="support.mine.ticketTitle"
      titleVars={{ number: ticket.number }}
    >
      <section
        ref={content}
        tabIndex={-1}
        aria-label={t('support.mine.ticketTitle', { number: ticket.number })}
      >
        {back}
        <p>
          <StatusChip tone={STATUS[ticket.status].tone}>{t(STATUS[ticket.status].key)}</StatusChip>
        </p>
        <dl>
          <dt>{t('support.field.module')}</dt>
          <dd>{ticket.moduleLabel}</dd>
          <dt>{t('support.field.category')}</dt>
          <dd>{t(CATEGORY_KEY[ticket.category])}</dd>
          <dt>{t('support.field.priority')}</dt>
          <dd>{t(PRIORITY[ticket.priority].key)}</dd>
          <dt>{t('support.column.raised')}</dt>
          <dd>
            <time dateTime={ticket.createdAt}>{clock.formatDateTime(ticket.createdAt)}</time>
          </dd>
          <dt>{t('support.mine.updatedAt')}</dt>
          <dd>
            <time dateTime={ticket.updatedAt}>{clock.formatDateTime(ticket.updatedAt)}</time>
          </dd>
        </dl>
        <h2>{t('support.field.description')}</h2>
        <p style={{ whiteSpace: 'pre-wrap' }}>{ticket.description}</p>
        <h2>{t('support.field.attachments')}</h2>
        {ticket.attachments.length === 0 ? (
          <p>{t('support.noAttachments')}</p>
        ) : (
          <ul aria-label={t('support.field.attachments')}>
            {ticket.attachments.map((item) => (
              <li key={item.id}>
                {/* A plain link: the API answers with the file, under its own name. */}
                <a href={ticketAttachmentHref(ticket.id, item.id)} download={item.name}>
                  {t('support.attachment', { name: item.name, size: sizeLabel(item.size) })}
                </a>
              </li>
            ))}
          </ul>
        )}
        <h2>{t('support.history')}</h2>
        <ol aria-label={t('support.history')}>
          {history.map((entry, index) => (
            <li key={`${entry.at}-${String(index)}`}>
              {t('support.historyEntry', {
                when: clock.formatDateTime(entry.at),
                status: t(statusKey(entry.status)),
                by: entry.by,
              })}
              {entry.note ? <p>{entry.note}</p> : null}
            </li>
          ))}
        </ol>
      </section>
    </PageFrame>
  );
}
