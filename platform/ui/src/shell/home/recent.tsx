import { useState } from 'react';
import { formatBranchRecent } from '../../datetime/format';
import { useBranchClock, useMessages } from '../../provider/use-ui';
import { IconChevronLeft, IconChevronRight, IconRecord, IconScreen } from '../glyphs';

/** Rows on one page of the widget. */
const pageSize = 5;

export interface RecentRow {
  key: string;
  kind: 'screen' | 'record';
  /** The record's name, or the screen's when the item is a screen. */
  label: string;
  /** What the record is: its screen's name. Left out for a screen. */
  detail?: string;
  /** When it was last opened, an instant. */
  at: string;
  href: string;
}

export interface RecentBodyProps {
  items: readonly RecentRow[];
  /** The instant the times are read against. Defaults to the browser clock. */
  now?: string | Date;
  onOpen: (href: string) => void;
}

function RecentRowLink({
  item,
  read,
  timeZone,
  onOpen,
}: {
  item: RecentRow;
  read: string | Date;
  timeZone: string;
  onOpen: (href: string) => void;
}) {
  return (
    <li>
      <a
        className="lq-home-row"
        href={item.href}
        onClick={(event) => {
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
            return;
          }
          event.preventDefault();
          onOpen(item.href);
        }}
      >
        <span className="lq-home-row-icon" aria-hidden="true">
          {item.kind === 'record' ? <IconRecord /> : <IconScreen />}
        </span>
        <span className="lq-home-row-text">
          <strong>{item.label}</strong>
          {item.detail ? (
            <>
              {' '}
              <span className="lq-home-row-detail">{item.detail}</span>
            </>
          ) : null}
        </span>{' '}
        <time className="lq-home-row-when" dateTime={item.at}>
          {formatBranchRecent(item.at, read, timeZone)}
        </time>
      </a>
    </li>
  );
}

function RecentList({
  items,
  read,
  timeZone,
  onOpen,
}: {
  items: readonly RecentRow[];
  read: string | Date;
  timeZone: string;
  onOpen: (href: string) => void;
}) {
  return (
    <ul className="lq-home-rows">
      {items.map((item) => (
        <RecentRowLink
          key={item.key}
          item={item}
          read={read}
          timeZone={timeZone}
          onOpen={onOpen}
        />
      ))}
    </ul>
  );
}

function RecentPager({
  from,
  shown,
  total,
  current,
  pages,
  onPage,
}: {
  from: number;
  shown: number;
  total: number;
  current: number;
  pages: number;
  onPage: (page: number) => void;
}) {
  const t = useMessages();
  if (pages <= 1) {
    return null;
  }
  return (
    <div className="lq-grid-pager lq-home-pager">
      <span className="lq-grid-pager-range">
        {t('grid.range', { from: from + 1, to: from + shown, total })}
      </span>
      <button
        type="button"
        className="lq-grid-pager-step"
        aria-label={t('grid.previous')}
        disabled={current === 0}
        onClick={() => onPage(current - 1)}
      >
        <IconChevronLeft />
      </button>
      <button
        type="button"
        className="lq-grid-pager-step"
        aria-label={t('grid.next')}
        disabled={current >= pages - 1}
        onClick={() => onPage(current + 1)}
      >
        <IconChevronRight />
      </button>
    </div>
  );
}

/** Recently opened screens and records, newest first; the widget frame supplies the card. */
export function RecentBody({ items, now, onOpen }: RecentBodyProps) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const [page, setPage] = useState(0);
  if (items.length === 0) {
    return (
      <div className="lq-home-rows-empty">
        <strong>{t('shell.home.recent.empty')}</strong>
      </div>
    );
  }
  const read = now ?? new Date();
  // The list can shrink while a later page is open; stay on its last page.
  const pages = Math.ceil(items.length / pageSize);
  const current = Math.min(page, pages - 1);
  const from = current * pageSize;
  const shown = items.slice(from, from + pageSize);
  return (
    <>
      <RecentList items={shown} read={read} timeZone={timeZone} onOpen={onOpen} />
      <RecentPager
        from={from}
        shown={shown.length}
        total={items.length}
        current={current}
        pages={pages}
        onPage={setPage}
      />
    </>
  );
}
