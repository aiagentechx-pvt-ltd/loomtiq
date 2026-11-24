import { Button, Dropdown, Input, Tabs } from 'antd';
import { useState, type ReactNode } from 'react';
import type { MessageKey } from '../i18n/en';
import { useMessages } from '../provider/use-ui';
import { IconColumns, IconMore, IconSearch } from '../shell/glyphs';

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
  active,
  activeCount,
  inactiveCount,
  onChange,
}: {
  active: 'active' | 'inactive';
  /** `null` while the count is not known, such as before the first read or after a failed one. */
  activeCount: number | null;
  inactiveCount: number | null;
  onChange?: (next: 'active' | 'inactive') => void;
}) {
  const t = useMessages();
  return (
    <Tabs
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

export function BulkActionBar({
  count,
  inactive,
  showDeactivate = true,
  showExport = true,
  onDeactivate,
  onExport,
  onClear,
}: {
  count: number;
  inactive?: boolean;
  showDeactivate?: boolean;
  showExport?: boolean;
  onDeactivate?: () => void;
  onExport?: () => void;
  onClear?: () => void;
}) {
  const t = useMessages();
  if (count === 0) {
    return null;
  }
  return (
    <div className="lq-bulk-bar">
      <p>{t('list.bulk.selected', { count })}</p>
      {showDeactivate ? (
        <Button onClick={onDeactivate}>
          {inactive ? t('list.bulk.reactivate') : t('list.bulk.deactivate')}
        </Button>
      ) : null}
      {showExport ? <Button onClick={onExport}>{t('list.bulk.export')}</Button> : null}
      <Button onClick={onClear}>{t('list.bulk.clear')}</Button>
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
  return (
    <Tabs
      aria-label={ariaLabel}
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
