import { useState, type CSSProperties } from 'react';
import type { GatePassRegisterRow } from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  FilterBar,
  LoadingState,
  MainAside,
  PagedLoadMore,
  PlanTableCard,
  Tabs,
  type PagedState,
} from '@loomtiq/ui/form';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { PassRegisterCard } from './pass-register-card';
import {
  isPassTabKey,
  passTabLabelKeys,
  passTabs,
  type PassRegisterFilter,
} from './pass-register-filter';
import { PassRegisterTable, type PassRegisterTableProps } from './pass-register-table';
import { PassRegisterTiles } from './pass-register-tiles';
import type { BranchPostings } from './posting-banner';
import { usePassRegister, type PassRegisterApi } from './use-pass-register';

const registerCrumbs: Crumb[] = [
  { labelKey: 'nav.purchasing' },
  { labelKey: 'gate.register.title' },
];

/** The search sits at the end of the tab row, and under the tabs where there is no room. */
const toolbarStyle: CSSProperties = { display: 'flex', flexWrap: 'wrap', gap: 16 };

/** The strip takes the room left over: at its own width it would clip the last tab's focus ring. */
const tabsStyle: CSSProperties = { flex: '1 1 auto' };

/** FilterBar grows to fill a row; at a set width it stays at the end and shows its whole hint. */
const searchStyle: CSSProperties = { flex: '0 1 360px' };

interface FilterProps {
  filter: PassRegisterFilter;
  onFilterChange: (filter: PassRegisterFilter) => void;
}

function RegisterToolbar({ filter, onFilterChange }: FilterProps) {
  const t = useMessages();
  return (
    <div style={toolbarStyle}>
      <div style={tabsStyle}>
        <Tabs
          aria-label={t('gate.register.tab.label')}
          active={filter.tab}
          onChange={(key) => {
            if (isPassTabKey(key)) {
              onFilterChange({ ...filter, tab: key });
            }
          }}
          items={passTabs.map((tab) => ({ key: tab, label: t(passTabLabelKeys[tab]) }))}
        />
      </div>
      <div style={searchStyle}>
        <FilterBar
          value={filter.search}
          placeholderKey="gate.register.search.placeholder"
          onSearch={(search) => {
            onFilterChange({ ...filter, search });
          }}
        />
      </div>
    </div>
  );
}

interface RegisterRowsProps extends Omit<PassRegisterTableProps, 'rows'> {
  state: PagedState<GatePassRegisterRow>;
  hasSearch: boolean;
  onRetry: () => void;
}

/** The passes, or why there are none to show. */
function RegisterRows({ state, hasSearch, onRetry, ...selection }: RegisterRowsProps) {
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="gate.register.loadFailed" onRetry={onRetry} />;
  }
  if (state.rows.length === 0) {
    return (
      <EmptyState
        kind={hasSearch ? 'no-match' : 'nothing-yet'}
        titleKey={hasSearch ? 'gate.register.empty.search' : 'gate.register.empty'}
      />
    );
  }
  return <PassRegisterTable rows={state.rows} {...selection} />;
}

/** The selected pass if it is still in the list, else the first one; none when the list is empty. */
function shownPass(
  state: PagedState<GatePassRegisterRow>,
  selectedId: string | null,
): GatePassRegisterRow | null {
  if (state.kind !== 'ready') {
    return null;
  }
  return state.rows.find((row) => row.gatePassId === selectedId) ?? state.rows[0] ?? null;
}

export interface PassRegisterScreenProps extends FilterProps {
  api: PassRegisterApi;
  /** Opens the document of a pass; undefined where the person lacks the permission. */
  openDocumentOf?: (row: GatePassRegisterRow) => (() => void) | undefined;
  /** How the branch's documents stand with the connected system. */
  postings?: BranchPostings;
}

/** The branch's gate passes of both directions, with the day's counts and the selected pass. */
export function PassRegisterScreen({
  api,
  filter,
  onFilterChange,
  openDocumentOf,
  postings,
}: PassRegisterScreenProps) {
  const t = useMessages();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const { list, newest } = usePassRegister(api, filter);
  const selected = shownPass(list.state, selectedId);
  const hasNextPage = list.state.kind === 'ready' && list.state.nextPageToken !== null;

  return (
    <PageFrame
      crumbs={registerCrumbs}
      titleKey="gate.register.title"
      subtitle={t('gate.register.subtitle')}
    >
      <PassRegisterTiles newest={newest.state} onRetryNewest={newest.retry} postings={postings} />
      <MainAside
        main={
          <PlanTableCard
            label={t('gate.register.title')}
            toolbar={<RegisterToolbar filter={filter} onFilterChange={onFilterChange} />}
            footer={
              hasNextPage ? (
                <PagedLoadMore state={list.state} onLoadMore={list.loadMore} />
              ) : undefined
            }
          >
            <RegisterRows
              state={list.state}
              hasSearch={filter.search.trim() !== ''}
              onRetry={list.retry}
              selectedId={selected?.gatePassId ?? null}
              onSelect={setSelectedId}
            />
          </PlanTableCard>
        }
        aside={
          selected === null ? null : (
            <PassRegisterCard row={selected} onOpenDocument={openDocumentOf?.(selected)} />
          )
        }
      />
    </PageFrame>
  );
}
