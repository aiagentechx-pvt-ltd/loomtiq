import { Button, Dropdown, Input, Tabs } from 'antd';
import { cloneElement, isValidElement, useId, useState, type ReactNode } from 'react';
import type { MessageKey } from '../i18n/en';
import { useMessages } from '../provider/use-ui';
import { IconColumns, IconMore, IconSearch } from '../shell/glyphs';
import { useTablistName } from './use-tablist-name';

export interface ColumnToggle {
  colId: string;
  header: string;
  visible: boolean;
}

export interface ColumnVisibilityApi {
  getColumns(): ColumnToggle[];
  setVisible(colId: string, visible: boolean): void;
}

export function ColumnChooser({ api }: { api: ColumnVisibilityApi }) {
  const t = useMessages();
  const columns = api.getColumns();
  return (
    <Dropdown
      trigger={['click']}
      menu={{
        items: columns.map((column) => ({
          key: column.colId,
          label: column.header,
          onClick: () => api.setVisible(column.colId, !column.visible),
        })),
      }}
    >
      <Button type="text" icon={<IconColumns />} className="lq-list-tool">
        {t('list.columns')}
      </Button>
    </Dropdown>
  );
}

export function FilterBar({
  chips,
  value,
  placeholderKey = 'list.search.placeholder',
  onSearch,
  onClear,
  showClear,
  children,
}: {
  chips?: Array<{ key: string; labelKey: MessageKey }>;
  value?: string;
  placeholderKey?: MessageKey;
  onSearch?: (value: string) => void;
  onClear?: () => void;
  showClear?: boolean;
  /** Screen filters, after search and before Clear filters. */
  children?: ReactNode;
}) {
  const t = useMessages();
  const [internal, setInternal] = useState('');
  const text = value ?? internal;
  return (
    <div className="lq-filter-bar">
      <label className="lq-filter-search">
        <span className="lq-filter-label">{t('list.search')}</span>
        <Input
          variant="filled"
          prefix={<IconSearch />}
          value={text}
          placeholder={t(placeholderKey)}
          onChange={(event) => {
            if (value === undefined) {
              setInternal(event.target.value);
            }
            onSearch?.(event.target.value);
          }}
        />
      </label>
      {children}
      {chips?.map((chip) => (
        <span key={chip.key}>{t(chip.labelKey)}</span>
      ))}
      {showClear ? (
        <Button type="text" onClick={onClear}>
          {t('list.clearFilters')}
        </Button>
      ) : null}
    </div>
  );
}

export function StatusTabs({
  'aria-label': ariaLabel,
  active,
  activeCount,
  inactiveCount,
  onChange,
}: {
  /** What the tabs split, such as the list's title. */
  'aria-label': string;
  active: 'active' | 'inactive';
  /** `null` while the count is not known, such as before the first read or after a failed one. */
  activeCount: number | null;
  inactiveCount: number | null;
  onChange?: (next: 'active' | 'inactive') => void;
}) {
  const t = useMessages();
  const tabsRef = useTablistName(ariaLabel);
  return (
    <Tabs
      ref={tabsRef}
      className="lq-status-tabs"
      activeKey={active}
      onChange={(key) => onChange?.(key === 'inactive' ? 'inactive' : 'active')}
      items={[
        { key: 'active', label: <TabLabel text={t('list.tabs.active')} count={activeCount} /> },
        {
          key: 'inactive',
          label: <TabLabel text={t('list.tabs.inactive')} count={inactiveCount} />,
        },
      ]}
    />
  );
}

/**
 * A tab's name and its count. The space keeps the accessible name "Active 8". An unknown count
 * draws no chip: an unavailable value is never shown as 0.
 */
function TabLabel({ text, count }: { text: string; count: number | null }) {
  if (count === null) {
    return <>{text}</>;
  }
  return (
    <>
      {text} <span className="lq-count">{count}</span>
    </>
  );
}

export interface BulkBarAction {
  key: string;
  label: string;
  onClick: () => void;
  primary?: boolean;
  disabled?: boolean;
}

export function BulkActionBar({
  count,
  inactive,
  showDeactivate = true,
  showExport = true,
  onDeactivate,
  onExport,
  onClear,
  actions,
  leading,
}: {
  count: number;
  inactive?: boolean;
  showDeactivate?: boolean;
  showExport?: boolean;
  onDeactivate?: () => void;
  onExport?: () => void;
  onClear?: () => void;
  /** Extra actions such as Assign or Retry selected (4). The label may include the selected count. */
  actions?: readonly BulkBarAction[];
  /** A disposition select with Apply, or similar controls before the buttons. */
  leading?: ReactNode;
}) {
  const t = useMessages();
  if (count === 0) {
    return null;
  }
  return (
    <div className="lq-bulk-bar">
      <p>{t('list.bulk.selected', { count })}</p>
      {leading ? <div className="lq-bulk-bar-leading">{leading}</div> : null}
      {showDeactivate ? (
        <Button onClick={onDeactivate}>
          {inactive ? t('list.bulk.reactivate') : t('list.bulk.deactivate')}
        </Button>
      ) : null}
      {showExport ? <Button onClick={onExport}>{t('list.bulk.export')}</Button> : null}
      {actions?.map((action) => (
        <Button
          key={action.key}
          type={action.primary ? 'primary' : 'default'}
          disabled={action.disabled}
          onClick={action.onClick}
        >
          {action.label}
        </Button>
      ))}
      <Button onClick={onClear}>{t('list.bulk.clear')}</Button>
    </div>
  );
}

export interface ReportFilterAction {
  key: string;
  label: string;
  onClick: () => void;
  primary?: boolean;
  /** Drawn as a default button, not primary (for Export). */
  export?: boolean;
}

/**
 * One labelled control in a `ReportFilters` bar. The label stays visible above the field.
 */
export function ReportFilterField({
  labelKey,
  children,
}: {
  labelKey: MessageKey;
  children: ReactNode;
}) {
  const t = useMessages();
  const labelId = useId();
  const controlId = useId();
  const control = isValidElement(children)
    ? cloneElement(children, {
        id: controlId,
        'aria-labelledby': labelId,
      } as Record<string, string>)
    : children;
  return (
    <div className="lq-report-filter-field">
      <label className="lq-report-filter-label" htmlFor={controlId}>
        <span id={labelId}>{t(labelKey)}</span>
      </label>
      {control}
    </div>
  );
}

/**
 * Labelled report fields and action buttons for MIS-style pages. Fields are `children`, `fields`, or
 * both; actions sit after them. At most one action should set `primary`. Export uses a default button.
 */
export function ReportFilters({
  children,
  fields,
  actions,
}: {
  children?: ReactNode;
  fields?: ReactNode;
  actions: readonly ReportFilterAction[];
}) {
  return (
    <div className="lq-report-filters">
      {fields}
      {children}
      {actions.map((action) => (
        <Button
          key={action.key}
          className="lq-report-filter-action"
          type={action.primary && !action.export ? 'primary' : 'default'}
          onClick={action.onClick}
        >
          {action.label}
        </Button>
      ))}
    </div>
  );
}

export interface CountTabItem {
  key: string;
  label: string;
  /** `null` while the count is not known. */
  count: number | null;
}

/**
 * Tabs over a list, each with its count chip, as `StatusTabs` draws Active and Inactive. For a
 * list split into more than two views. The accessible name of a tab stays "Active 8".
 */
export function CountTabs({
  'aria-label': ariaLabel,
  items,
  active,
  onChange,
}: {
  'aria-label': string;
  items: readonly CountTabItem[];
  active: string;
  onChange: (key: string) => void;
}) {
  const tabsRef = useTablistName(ariaLabel);
  return (
    <Tabs
      ref={tabsRef}
      className="lq-status-tabs"
      activeKey={active}
      onChange={onChange}
      items={items.map((item) => ({
        key: item.key,
        label: <TabLabel text={item.label} count={item.count} />,
      }))}
    />
  );
}

export interface RowMenuItem {
  key: string;
  label: string;
  onClick: () => void;
}

/**
 * The small "Row actions" menu at the end of a list row or card. Draws nothing when there is no
 * item. `label` names the row it acts on, such as "Row actions for Priya Nair".
 */
export function RowMenu({ label, items }: { label: string; items: readonly RowMenuItem[] }) {
  if (items.length === 0) {
    return null;
  }
  return (
    <Dropdown
      trigger={['click']}
      menu={{
        items: items.map((item) => ({ key: item.key, label: item.label, onClick: item.onClick })),
      }}
    >
      <Button type="text" size="small" icon={<IconMore />} aria-label={label} />
    </Dropdown>
  );
}
