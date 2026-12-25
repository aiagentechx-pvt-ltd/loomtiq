import { Badge, Button, Dropdown, Tabs, theme } from 'antd';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTablistName } from '../components/use-tablist-name';
import { formatBranchRecent } from '../datetime/format';
import { useBranchClock, useMessages } from '../provider/use-ui';
import { IconBellLarge, IconBellLine, IconCheck, IconHelpdesk, IconRotateCcw } from './glyphs';
import { WidgetFailed, WidgetSkeleton } from './home/widget-frame';

/** Draws the count inside the button's corner, so the header does not cut it. */
const BADGE_OFFSET: [number, number] = [-8, 8];

export type NotificationTone = 'info' | 'success' | 'warning' | 'error';

export interface NotificationRow {
  id: string;
  /** What happened, from the catalogue: "Approval needed". */
  title: string;
  /** The record it is about: "Northwind Packaging". */
  subject: string;
  /** When it was sent, an instant. */
  at: string;
  unread: boolean;
  tone: NotificationTone;
  /** A note under the subject, such as the record's branch when it is not the tab's. */
  detail?: string;
  /** False when the user can no longer open the record: the row is drawn without a link. */
  openable: boolean;
}

export interface NotificationMenuProps {
  /** Every unread notification, not only the rows read. */
  unread: number;
  /** The newest rows. `undefined` while they are read. */
  rows?: readonly NotificationRow[];
  /** The last read of the rows failed. */
  failed?: boolean;
  /** The instant the times are read against. Defaults to the browser clock. */
  now?: string | Date;
  /** The panel opened or closed. The host reads the rows when it opens. */
  onOpenChange?: (open: boolean) => void;
  onRetry?: () => void;
  /** A row was chosen. The panel closes first. */
  onOpen?: (id: string) => void;
  onMarkAllRead?: () => void;
}

/** The badge's own limit: above nine it reads `9+`. */
const badgeLimit = 9;

/** The tone's icon. The words carry the meaning; the icon and its colour only group the rows. */
const toneIcons: Record<NotificationTone, ReactNode> = {
  info: <IconHelpdesk />,
  success: <IconCheck />,
  warning: <IconBellLine />,
  error: <IconRotateCcw />,
};

const toneColours: Record<NotificationTone, string> = {
  info: 'blue',
  success: 'teal',
  warning: 'amber',
  error: 'rose',
};

function Row({
  row,
  read,
  onOpen,
}: {
  row: NotificationRow;
  read: Date | string;
  onOpen: (id: string) => void;
}) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const tone = toneColours[row.tone];
  const body = (
    <>
      <span
        className="lq-notify-icon"
        aria-hidden="true"
        style={{
          color: `var(--lq-tone-${tone}-strong)`,
          background: `var(--lq-tone-${tone}-soft)`,
        }}
      >
        {toneIcons[row.tone]}
      </span>
      <span className="lq-notify-text">
        <strong>{row.title}</strong>
        <span className="lq-notify-subject">{row.subject}</span>
        {row.detail ? <span className="lq-notify-subject">{row.detail}</span> : null}
      </span>
      <span className="lq-notify-end">
        <time dateTime={row.at}>{formatBranchRecent(row.at, read, timeZone)}</time>
        {row.unread ? (
          <span className="lq-notify-dot" title={t('shell.notifications.unreadRow')}>
            <span className="lq-frame-sr">{t('shell.notifications.unreadRow')}</span>
          </span>
        ) : null}
      </span>
    </>
  );
  return (
    <li>
      {row.openable ? (
        <button
          type="button"
          className="lq-notify-row"
          data-unread={row.unread}
          onClick={() => onOpen(row.id)}
        >
          {body}
        </button>
      ) : (
        <div className="lq-notify-row" data-unread={row.unread}>
          {body}
        </div>
      )}
    </li>
  );
}

function Rows({
  rows,
  read,
  onOpen,
}: {
  rows: readonly NotificationRow[];
  read: Date | string;
  onOpen: (id: string) => void;
}) {
  const t = useMessages();
  if (rows.length === 0) {
    return (
      <div className="lq-home-rows-empty">
        <strong>{t('shell.notifications.empty')}</strong>
      </div>
    );
  }
  return (
    <ul className="lq-notify-rows">
      {rows.map((row) => (
        <Row key={row.id} row={row} read={read} onOpen={onOpen} />
      ))}
    </ul>
  );
}

function panelTabBody(options: {
  failed?: boolean;
  shown: readonly NotificationRow[] | undefined;
  read: Date | string;
  failedText: string;
  retryText: string;
  onRetry?: () => void;
  onOpen: (id: string) => void;
}): ReactNode {
  if (options.failed && options.shown === undefined) {
    return (
      <WidgetFailed
        failedText={options.failedText}
        retryText={options.retryText}
        onRetry={() => options.onRetry?.()}
      />
    );
  }
  if (options.shown === undefined) {
    return <WidgetSkeleton inset />;
  }
  return <Rows rows={options.shown} read={options.read} onOpen={options.onOpen} />;
}

function PanelHead({
  unread,
  rows,
  onMarkAllRead,
}: {
  unread: number;
  rows: readonly NotificationRow[] | undefined;
  onMarkAllRead?: () => void;
}) {
  const t = useMessages();
  return (
    <div className="lq-notify-head">
      <h2>{t('shell.notifications')}</h2>
      <Button
        type="link"
        size="small"
        disabled={unread === 0 || !rows || rows.length === 0}
        onClick={() => onMarkAllRead?.()}
      >
        {t('shell.notifications.markAllRead')}
      </Button>
    </div>
  );
}

function PanelTabs({
  unread,
  rows,
  failed,
  read,
  onRetry,
  onOpen,
}: {
  unread: number;
  rows: readonly NotificationRow[] | undefined;
  failed?: boolean;
  read: Date | string;
  onRetry?: () => void;
  onOpen: (id: string) => void;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  const [tab, setTab] = useState<'all' | 'unread'>('all');
  const tabsRef = useTablistName(t('shell.notifications'));
  const tabBody = (shown: readonly NotificationRow[] | undefined) =>
    panelTabBody({
      failed,
      shown,
      read,
      failedText: t('shell.notifications.failed'),
      retryText: t('shell.home.tryAgain'),
      onRetry,
      onOpen,
    });
  return (
    <Tabs
      ref={tabsRef}
      size="small"
      activeKey={tab}
      onChange={(key) => setTab(key === 'unread' ? 'unread' : 'all')}
      tabBarStyle={{ margin: 0, paddingInline: token.padding }}
      items={[
        { key: 'all', label: t('shell.notifications.all'), children: tabBody(rows) },
        {
          key: 'unread',
          label: t('shell.notifications.unreadTab', { count: unread }),
          children: tabBody(rows?.filter((row) => row.unread)),
        },
      ]}
    />
  );
}

function Panel({
  unread,
  rows,
  failed,
  now,
  onRetry,
  onOpen,
  onMarkAllRead,
  onClose,
}: Omit<NotificationMenuProps, 'onOpenChange' | 'onOpen'> & {
  onOpen: (id: string) => void;
  onClose: () => void;
}) {
  const t = useMessages();
  const { token } = theme.useToken();
  const panel = useRef<HTMLDivElement>(null);
  // Focus moves into the panel as it opens, as the other header panels do.
  useEffect(() => {
    panel.current?.focus();
  }, []);
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label={t('shell.notifications')}
      tabIndex={-1}
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          onClose();
        }
      }}
      className="lq-notify-panel"
      style={{
        background: token.colorBgElevated,
        border: `${token.lineWidth}px solid ${token.colorBorderSecondary}`,
        borderRadius: token.borderRadiusLG,
        boxShadow: token.boxShadowSecondary,
      }}
    >
      <PanelHead unread={unread} rows={rows} onMarkAllRead={onMarkAllRead} />
      <PanelTabs
        unread={unread}
        rows={rows}
        failed={failed}
        read={now ?? new Date()}
        onRetry={onRetry}
        onOpen={onOpen}
      />
    </div>
  );
}

/** The header bell and its panel: badge (`9+` above nine), then All / Unread rows. */
export function NotificationMenu(props: NotificationMenuProps) {
  const { unread, onOpenChange } = props;
  const t = useMessages();
  const [open, setOpen] = useState(false);
  const bell = useRef<HTMLButtonElement>(null);
  const change = (next: boolean) => {
    setOpen(next);
    onOpenChange?.(next);
  };
  return (
    <Badge count={unread} overflowCount={badgeLimit} offset={BADGE_OFFSET}>
      {/* Badge wraps Dropdown so the Button stays the trigger antd can ref and click. */}
      <Dropdown
        trigger={['click']}
        open={open}
        onOpenChange={change}
        destroyOnHidden
        popupRender={() => (
          <Panel
            {...props}
            onClose={() => {
              change(false);
              bell.current?.focus();
            }}
            onOpen={(id) => {
              change(false);
              props.onOpen?.(id);
            }}
          />
        )}
      >
        <Button
          ref={bell}
          type="text"
          aria-label={t('shell.notifications')}
          aria-haspopup="dialog"
          aria-expanded={open}
          icon={<IconBellLarge />}
        />
      </Dropdown>
      {unread > 0 ? (
        <span className="lq-frame-sr lq-header-unread">
          {t('shell.notifications.unread', { count: unread })}
        </span>
      ) : null}
    </Badge>
  );
}
