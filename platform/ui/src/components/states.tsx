import { Button, Skeleton, theme, Typography } from 'antd';
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import type { MessageKey, MessageValues } from '../i18n/en';
import { useBranchClock, useMessages } from '../provider/use-ui';
import { StateArt, type StateArtKind } from './state-art';

/** What an empty block means. It picks the drawing, so a screen cannot leave the drawing out. */
export type EmptyKind = 'nothing-yet' | 'no-match' | 'all-done' | 'first-time';

/**
 * An empty block: the drawing for its kind, a short title and at most one action. The action is
 * never a second primary: give none when the page header already offers it. Only `first-time`
 * makes its action primary. `compact` is for a pane under 200px tall, which shows the title alone.
 */
export function EmptyState({
  kind,
  titleKey,
  titleVars,
  actionKey,
  actionVars,
  onAction,
  compact = false,
}: {
  kind: EmptyKind;
  titleKey: MessageKey;
  titleVars?: MessageValues;
  actionKey?: MessageKey;
  actionVars?: MessageValues;
  onAction?: () => void;
  compact?: boolean;
}) {
  const t = useMessages();
  return (
    <div className="lq-empty" data-kind={kind}>
      {compact ? null : <StateArt kind={kind} />}
      <p className="lq-empty-title">{t(titleKey, titleVars)}</p>
      {actionKey ? (
        <Button type={kind === 'first-time' ? 'primary' : 'default'} onClick={onAction}>
          {t(actionKey, actionVars)}
        </Button>
      ) : null}
    </div>
  );
}

/** Stub widths for the table skeleton's columns, so the rows read as data rather than a solid block. */
const tableStubWidths = ['40%', '72%', '56%', '64%', '32%'] as const;

function TableSkeleton({ rows }: { rows: number }) {
  const bar = (width: string) => (
    <Skeleton active title={{ width }} paragraph={false} styles={{ title: { margin: 0 } }} />
  );
  return (
    <div className="lq-table-skeleton">
      <div className="lq-table-skeleton-row lq-table-skeleton-head">
        {tableStubWidths.map((width, column) => (
          <span key={column}>{bar(column === 0 ? '48%' : '36%')}</span>
        ))}
      </div>
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="lq-table-skeleton-row">
          {tableStubWidths.map((width, column) => (
            <span key={column}>{bar(tableStubWidths[(row + column) % tableStubWidths.length] ?? width)}</span>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * The placeholder while a block reads its content. `table` draws a header and rows at the grid's
 * height; `block` draws text lines. The word "Loading" is for screen readers only, and the
 * drawing fades in after a short delay so a fast read never flashes it.
 */
export function LoadingState({
  variant = 'block',
  rows = 8,
}: {
  variant?: 'block' | 'table';
  /** Rows drawn by the `table` variant. */
  rows?: number;
}) {
  const t = useMessages();
  return (
    <div aria-busy="true" aria-live="polite" className="lq-loading">
      <p className="lq-sr-only">{t('list.loading')}</p>
      <div className="lq-loading-art" aria-hidden="true">
        {variant === 'table' ? (
          <TableSkeleton rows={rows} />
        ) : (
          <Skeleton active paragraph={{ rows: 6 }} title={false} />
        )}
      </div>
    </div>
  );
}

/** A drawing, a short title, the reason and at most one action, centred in the space the content would fill. */
export function StateBlock({
  art,
  title,
  children,
  note,
  action,
  size = 'block',
  role = 'alert',
}: {
  art: StateArtKind;
  title: string;
  children?: ReactNode;
  /** A second quiet line under the reason, such as an error code. */
  note?: ReactNode;
  action?: ReactNode;
  /** `page` when the state is the whole screen: the larger drawing and the title as a heading. */
  size?: 'block' | 'page';
  /** `status` for a state that is not a problem, such as a screen that is not built yet. */
  role?: 'alert' | 'status';
}) {
  const { token } = theme.useToken();
  return (
    <div
      role={role}
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: token.sizeXS,
        padding: `${token.paddingXL}px ${token.paddingLG}px`,
        textAlign: 'center',
      }}
    >
      <StateArt kind={art} size={size} />
      {size === 'page' ? (
        <Typography.Title level={2} style={{ margin: 0, fontSize: token.fontSizeHeading2 }}>
          {title}
        </Typography.Title>
      ) : (
        <Typography.Text strong>{title}</Typography.Text>
      )}
      {children ? <Typography.Text type="secondary">{children}</Typography.Text> : null}
      {note ? <Typography.Text type="secondary">{note}</Typography.Text> : null}
      {action ? <div style={{ marginTop: token.marginXXS }}>{action}</div> : null}
    </div>
  );
}

function subscribeOnline(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

/** False only when the browser knows it has no network; a failed request alone does not prove that. */
function useOnline() {
  return useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
}

export function ErrorState({
  titleKey = 'list.error.load',
  titleVars,
  onRetry,
}: {
  titleKey?: MessageKey;
  titleVars?: MessageValues;
  onRetry?: () => void;
}) {
  const t = useMessages();
  const online = useOnline();
  return (
    <StateBlock
      art={online ? 'did-not-load' : 'connection-lost'}
      title={t(online ? 'state.didNotLoad' : 'state.connectionLost')}
      action={onRetry ? <Button onClick={onRetry}>{t('list.error.retry')}</Button> : undefined}
    >
      {t(titleKey, titleVars)}
    </StateBlock>
  );
}

/** The screen is not open to this user. `message` says what they cannot see; `action` is how to ask for it. */
export function NoAccessState({
  message,
  action,
  size = 'block',
}: {
  message: string;
  action?: ReactNode;
  /** `page` when the message replaces the whole screen. */
  size?: 'block' | 'page';
}) {
  const t = useMessages();
  return (
    <StateBlock art="no-access" title={t('state.noAccess')} action={action} size={size}>
      {message}
    </StateBlock>
  );
}

export function AuditMeta({
  createdBy,
  createdAt,
  updatedBy,
  updatedAt,
  version,
  onHistory,
  compact = false,
}: {
  createdBy: string;
  createdAt: string;
  updatedBy: string;
  updatedAt: string;
  version: number;
  onHistory?: () => void;
  /** Two short rows, Created and Updated, with no version. */
  compact?: boolean;
}) {
  const t = useMessages();
  const { formatDateTime } = useBranchClock();
  const { token } = theme.useToken();
  if (compact) {
    const rows = [
      { label: t('audit.createdLabel'), name: createdBy, at: createdAt },
      { label: t('audit.updatedLabel'), name: updatedBy, at: updatedAt },
    ];
    return (
      <dl
        style={{
          display: 'grid',
          gridTemplateColumns: 'max-content 1fr',
          columnGap: token.margin,
          rowGap: token.marginXXS,
          margin: 0,
          paddingTop: token.padding,
          borderTop: `1px solid ${token.colorBorderSecondary}`,
          fontSize: token.fontSizeSM,
          color: token.colorTextSecondary,
        }}
      >
        {rows.map((row) => (
          <div key={row.label} style={{ display: 'contents' }}>
            <dt>{row.label}</dt>
            <dd style={{ margin: 0, color: token.colorText, fontVariantNumeric: 'tabular-nums' }}>
              {t('audit.compactValue', { when: formatDateTime(row.at), name: row.name })}
            </dd>
          </div>
        ))}
      </dl>
    );
  }
  return (
    <div>
      <p>{t('audit.created', { name: createdBy, when: formatDateTime(createdAt) })}</p>
      <p>
        {t('audit.updated', {
          name: updatedBy,
          when: formatDateTime(updatedAt),
          version,
        })}
      </p>
      {onHistory ? (
        <button type="button" onClick={onHistory}>
          {t('audit.viewHistory')}
        </button>
      ) : null}
    </div>
  );
}

/** A short confirmation at the bottom of the viewport. It closes itself. */
export function StatusToast({
  open,
  children,
  onClose,
  seconds = 6,
}: {
  open: boolean;
  children: ReactNode;
  onClose: () => void;
  seconds?: number;
}) {
  const { token } = theme.useToken();
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!open) {
      return;
    }
    const timer = window.setTimeout(() => close.current(), seconds * 1000);
    return () => window.clearTimeout(timer);
  }, [open, seconds]);
  if (!open) {
    return null;
  }
  return (
    <div
      role="status"
      style={{
        position: 'fixed',
        zIndex: token.zIndexPopupBase,
        insetInlineStart: '50%',
        bottom: token.marginLG,
        transform: 'translateX(-50%)',
        padding: '10px 16px',
        fontSize: 13,
        lineHeight: '18px',
        whiteSpace: 'nowrap',
        color: 'var(--lq-color-inverse-text)',
        background: 'var(--lq-color-inverse)',
        borderRadius: token.borderRadius,
        boxShadow: token.boxShadow,
      }}
    >
      {children}
    </div>
  );
}
