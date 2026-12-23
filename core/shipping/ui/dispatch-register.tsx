import type { CSSProperties } from 'react';
import {
  EmptyState,
  ErrorState,
  FilterBar,
  LoadingState,
  PlanTableCard,
  Tabs,
  type PagedState,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { DispatchRow } from './dispatch-filter';
import { DispatchTable, type DispatchTableProps } from './dispatch-table';
import {
  dispatchTabOf,
  dispatchTabs,
  isDispatchTabKey,
  type DispatchTabKey,
} from './dispatch-tabs';

export interface DispatchRegisterProps extends Omit<DispatchTableProps, 'rows'> {
  /** The load of the board; `shown` is what its tab and search leave of the rows read. */
  state: PagedState<DispatchRow>;
  shown: readonly DispatchRow[];
  tabKey: DispatchTabKey;
  onTabChange: (key: DispatchTabKey) => void;
  search: string;
  onSearch: (text: string) => void;
  onRetry: () => void;
}

/** The search sits at the end of the tab row, and under the tabs where there is no room. */
const toolbarStyle: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: 16,
};

/** The strip takes the room left over: at its own width it would clip the last tab's focus ring. */
const tabsStyle: CSSProperties = { flex: '1 1 auto' };

/** FilterBar grows to fill a row; at a set width it stays at the end and shows its whole hint. */
const searchStyle: CSSProperties = { flex: '0 1 400px' };

/** The tabs and search above the table of dispatches, and its loading, failed and empty words. */
export function DispatchRegister({
  state,
  shown,
  tabKey,
  onTabChange,
  search,
  onSearch,
  onRetry,
  ...selection
}: DispatchRegisterProps) {
  const t = useMessages();
  const hasSearch = search.trim() !== '';
  return (
    <PlanTableCard
      label={t('shipping.title')}
      toolbar={
        <div style={toolbarStyle}>
          <div style={tabsStyle}>
            <Tabs
              aria-label={t('shipping.tab.label')}
              active={tabKey}
              onChange={(key) => {
                if (isDispatchTabKey(key)) {
                  onTabChange(key);
                }
              }}
              items={dispatchTabs.map((entry) => ({ key: entry.key, label: t(entry.labelKey) }))}
            />
          </div>
          <div style={searchStyle}>
            <FilterBar
              value={search}
              placeholderKey="shipping.search.placeholder"
              onSearch={onSearch}
            />
          </div>
        </div>
      }
    >
      {state.kind === 'loading' ? <LoadingState /> : null}
      {state.kind === 'failed' ? (
        <ErrorState titleKey="shipping.error.load" onRetry={onRetry} />
      ) : null}
      {state.kind === 'ready' && shown.length === 0 ? (
        <EmptyState
          kind={hasSearch ? 'no-match' : 'nothing-yet'}
          titleKey={hasSearch ? 'shipping.empty.search' : dispatchTabOf(tabKey).emptyKey}
        />
      ) : null}
      {state.kind === 'ready' && shown.length > 0 ? (
        <DispatchTable rows={shown} {...selection} />
      ) : null}
    </PlanTableCard>
  );
}
