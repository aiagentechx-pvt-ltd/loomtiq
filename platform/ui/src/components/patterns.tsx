import { Button, Drawer, theme } from 'antd';
import { useId, type AriaAttributes, type ReactNode } from 'react';
import type { MessageKey } from '../i18n/en';
import { UiKitProvider } from '../provider/ui-provider';
import { useMessages } from '../provider/use-ui';
import { busyButton } from './busy';

export function EntityDrawer({
  open,
  mode,
  width = 480,
  onClose,
  children,
  formId,
  readOnly = false,
  primaryKey,
  titleKey,
  title,
  busy = false,
}: {
  open: boolean;
  mode: 'create' | 'edit';
  width?: 480 | 640;
  onClose: () => void;
  children?: ReactNode;
  formId?: string;
  readOnly?: boolean;
  primaryKey?: MessageKey;
  /** A screen's own drawer title. Without it the generic create or edit title shows. */
  titleKey?: MessageKey;
  /** A title the screen draws itself, such as the record's name. It wins over `titleKey`. */
  title?: ReactNode;
  /** The save is running: the primary button shows a spinner and ignores another click. */
  busy?: boolean;
}) {
  const t = useMessages();
  const primary = primaryKey ?? (mode === 'create' ? 'form.create' : 'form.save');
  return (
    <Drawer
      open={open}
      width={width}
      title={
        title === undefined ? (
          titleKey ? (
            t(titleKey)
          ) : mode === 'create' ? (
            t('form.drawer.create')
          ) : (
            t('form.drawer.edit')
          )
        ) : (
          <UiKitProvider>{title}</UiKitProvider>
        )
      }
      // The drawer renders outside the page root: the body re-provides the kit so the
      // `--lq-*` variables and the focus ring reach the form.
      classNames={{
        header: 'lq-entity-drawer',
        body: 'lq-entity-drawer',
        footer: 'lq-entity-drawer',
      }}
      onClose={onClose}
      footer={
        <UiKitProvider>
          <div className="lq-drawer-actions">
            <Button onClick={onClose}>{readOnly ? t('form.close') : t('form.cancel')}</Button>
            {readOnly ? null : (
              <Button type="primary" htmlType="submit" form={formId} {...busyButton(busy)}>
                {t(primary)}
              </Button>
            )}
          </div>
        </UiKitProvider>
      }
    >
      <UiKitProvider>{children}</UiKitProvider>
    </Drawer>
  );
}

/** A record page: its fields in a card, and Save and Cancel in a bar that stays in view. */
export function EntityPage({
  children,
  onSave,
  onCancel,
  readOnly = false,
  saveKey = 'form.save',
  busy = false,
}: {
  children?: ReactNode;
  onSave?: () => void;
  onCancel?: () => void;
  readOnly?: boolean;
  saveKey?: 'form.save' | 'conflict.save';
  /** The save is running: Save shows a spinner and ignores another click. */
  busy?: boolean;
}) {
  const t = useMessages();
  return (
    <div className="lq-entity-page">
      <div className="lq-entity-card">{children}</div>
      {readOnly ? null : (
        <div className="lq-sticky-actions">
          <Button onClick={onCancel}>{t('form.cancel')}</Button>
          <Button type="primary" {...busyButton(busy)} onClick={onSave}>
            {t(saveKey)}
          </Button>
        </div>
      )}
    </div>
  );
}

/**
 * A titled group of fields on a record page. Fields sit in two columns where there is room; a
 * multi-line field takes the whole row.
 */
export function FormSection({
  titleKey,
  noteKey,
  card = false,
  columns = 2,
  children,
}: {
  titleKey: MessageKey;
  /** One line under the title, for legal or statutory context only. */
  noteKey?: MessageKey;
  /** The section is its own card, with its title in a header band. */
  card?: boolean;
  /** Three columns where there is room, for a wide record page. */
  columns?: 2 | 3;
  children?: ReactNode;
}) {
  const t = useMessages();
  const titleId = useId();
  const grid = columns === 3 ? 'lq-form-grid lq-form-grid-3' : 'lq-form-grid';
  if (card) {
    return (
      <section className="lq-section-card" aria-labelledby={titleId}>
        <h2 id={titleId} className="lq-section-card-title">
          {t(titleKey)}
        </h2>
        <div className="lq-section-card-body">
          {noteKey ? <p className="lq-record-section-note">{t(noteKey)}</p> : null}
          <div className={grid}>{children}</div>
        </div>
      </section>
    );
  }
  return (
    <section className="lq-record-section" aria-labelledby={titleId}>
      <h2 id={titleId} className="lq-record-section-title">
        {t(titleKey)}
      </h2>
      {noteKey ? <p className="lq-record-section-note">{t(noteKey)}</p> : null}
      <div className={grid}>{children}</div>
    </section>
  );
}

export type StackGap = 'small' | 'medium' | 'large';

export interface StackProps extends Pick<
  AriaAttributes,
  'aria-busy' | 'aria-label' | 'aria-labelledby'
> {
  /** `section` for a landmark a screen names; `div` otherwise. */
  as?: 'div' | 'section';
  /** small 8, medium 16, large 24 at the default size step. */
  gap?: StackGap;
  children?: ReactNode;
}

/**
 * A screen's blocks (a note, a banner, a card) one above the other. The gap is the only space
 * between them: a child's own margins are cleared, so nothing relies on a browser default.
 */
export function Stack({ as: Tag = 'div', gap = 'medium', children, ...aria }: StackProps) {
  const { token } = theme.useToken();
  const size = { small: token.marginXS, medium: token.margin, large: token.marginLG }[gap];
  return (
    <Tag className="lq-stack" style={{ gap: size }} {...aria}>
      {children}
    </Tag>
  );
}

export interface PlanTableCardProps {
  /** The accessible name of the scroll region; a screen passes its translated title. */
  label: string;
  /** Filters, tabs or a search field, above the table. */
  toolbar?: ReactNode;
  /** Below the table, such as the screen's Load more. */
  footer?: ReactNode;
  /** The plan table. */
  children?: ReactNode;
  /** `wrap` lets a cell break over lines; `single-line` keeps each cell on one line and scrolls sideways. */
  cells?: 'wrap' | 'single-line';
  /** `compact` is for a short table inside a dashboard card: 13px text in lower rows. */
  rows?: 'default' | 'compact';
}

/**
 * One card for a plan table, its filters and its Load more. The table scrolls sideways inside
 * the card, and the scroll region takes the keyboard focus so a wide table can be reached.
 */
export function PlanTableCard({
  label,
  toolbar,
  footer,
  children,
  cells = 'wrap',
  rows = 'default',
}: PlanTableCardProps) {
  const scrollClass =
    cells === 'single-line'
      ? 'lq-plan-table-scroll lq-plan-table-scroll-single-line'
      : 'lq-plan-table-scroll';
  return (
    <div className="lq-list-card">
      {toolbar ? <div className="lq-card-toolbar">{toolbar}</div> : null}
      <div
        className={scrollClass}
        data-rows={rows === 'compact' ? 'compact' : undefined}
        role="region"
        aria-label={label}
        tabIndex={0}
      >
        {children}
      </div>
      {footer ? <div className="lq-card-footer">{footer}</div> : null}
    </div>
  );
}

/** The card a single-record form sits in. */
export function FormCard({ children }: { children?: ReactNode }) {
  const { token } = theme.useToken();
  return (
    <div
      style={{
        boxSizing: 'border-box',
        maxWidth: 640,
        display: 'flex',
        flexDirection: 'column',
        gap: token.margin,
        padding: token.paddingMD,
        background: token.colorBgContainer,
        border: `1px solid ${token.colorBorderSecondary}`,
        borderRadius: token.borderRadiusLG,
      }}
    >
      {children}
    </div>
  );
}
