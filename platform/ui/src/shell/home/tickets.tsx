import { formatBranchRecent } from '../../datetime/format';
import type { MessageKey } from '../../i18n/en';
import { useBranchClock, useMessages } from '../../provider/use-ui';
import { IconHelpdesk } from '../glyphs';
import { WidgetSkeleton } from './widget-frame';

export interface TicketRow {
  id: string;
  /** The system number, such as `TKT26/1001/42`. */
  number: string;
  status: string;
  /** When it last changed, an instant. */
  updatedAt: string;
}

export interface TicketsBodyProps {
  /** `undefined` while reading. */
  tickets: readonly TicketRow[] | undefined;
  /** The instant the times are read against. Defaults to the browser clock. */
  now?: string | Date;
}

const statusKeys: Readonly<Record<string, MessageKey>> = {
  open: 'support.status.open',
  'in-progress': 'support.status.in-progress',
  resolved: 'support.status.resolved',
  closed: 'support.status.closed',
};

/** The user's own tickets, newest first, as My Home's list rows; the widget frame supplies the card. */
export function TicketsBody({ tickets, now }: TicketsBodyProps) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  if (tickets === undefined) {
    return <WidgetSkeleton inset />;
  }
  if (tickets.length === 0) {
    return (
      <div className="lq-home-rows-empty">
        <strong>{t('shell.home.tickets.empty')}</strong>
      </div>
    );
  }
  const read = now ?? new Date();
  return (
    <ul className="lq-home-rows">
      {tickets.map((ticket) => (
        <li key={ticket.id} className="lq-home-row">
          <span className="lq-home-row-icon" aria-hidden="true">
            <IconHelpdesk />
          </span>
          <span className="lq-home-row-text">
            <strong>{ticket.number}</strong>{' '}
            <span className="lq-home-row-detail">
              {t(statusKeys[ticket.status] ?? 'support.status.other')}
            </span>
          </span>{' '}
          <time className="lq-home-row-when" dateTime={ticket.updatedAt}>
            {formatBranchRecent(ticket.updatedAt, read, timeZone)}
          </time>
        </li>
      ))}
    </ul>
  );
}
