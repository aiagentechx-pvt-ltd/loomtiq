import { useCallback, useState } from 'react';
import type { RecipeRow } from '@loomtiq/contracts';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  PagedLoadMore,
  PlanTableCard,
  usePagedLoad,
  type ActionGrant,
  type PagedState,
} from '@loomtiq/ui/form';
import { AccessDenied, PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import type { ProductionApi } from './production-api';
import { mayDo } from './production-permission';
import { noRecipeFilters, RecipeFilters, type RecipeFilterValues } from './recipe-filters';
import { RecipeTable } from './recipe-table';
import type { FindItems } from './use-item-search';

const PAGE_SIZE = 50;

const recipeListCrumbs: Crumb[] = [
  { labelKey: 'nav.production' },
  { labelKey: 'production.recipes.title' },
];

export interface RecipeListScreenProps {
  api: Pick<ProductionApi, 'recipes'>;
  /** Without `production.recipe.view` the screen shows no recipe. */
  grants: readonly ActionGrant[];
  /** Without it the list has no filter by item: the person may not search the items. */
  findItems?: FindItems;
  onOpen: (recipeId: string) => void;
}

interface RecipeRowsProps {
  state: PagedState<RecipeRow>;
  isFiltered: boolean;
  onOpen: (recipeId: string) => void;
  onClearFilters: () => void;
  onRetry: () => void;
}

function RecipeRows({ state, isFiltered, onOpen, onClearFilters, onRetry }: RecipeRowsProps) {
  if (state.kind === 'loading') {
    return <LoadingState />;
  }
  if (state.kind === 'failed') {
    return <ErrorState titleKey="production.recipes.error.load" onRetry={onRetry} />;
  }
  if (state.rows.length > 0) {
    return <RecipeTable rows={state.rows} onOpen={onOpen} />;
  }
  if (isFiltered) {
    return (
      <EmptyState
        kind="no-match"
        titleKey="production.recipes.empty.filtered"
        actionKey="list.clearFilters"
        onAction={onClearFilters}
      />
    );
  }
  return <EmptyState kind="nothing-yet" titleKey="production.recipes.empty" />;
}

function RecipeList({ api, findItems, onOpen }: Omit<RecipeListScreenProps, 'grants'>) {
  const t = useMessages();
  const [filters, setFilters] = useState<RecipeFilterValues>(noRecipeFilters);
  const { outputItem, status } = filters;
  const fetchPage = useCallback(
    (pageToken: string | undefined) =>
      api.recipes({ outputItemId: outputItem?.itemId, status, pageSize: PAGE_SIZE, pageToken }),
    [api, outputItem, status],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  const hasMore = state.kind === 'ready' && state.nextPageToken !== null;

  return (
    <PageFrame
      crumbs={recipeListCrumbs}
      titleKey="production.recipes.title"
      subtitle={t('production.recipes.subtitle')}
    >
      <PlanTableCard
        label={t('production.recipes.title')}
        toolbar={<RecipeFilters values={filters} findItems={findItems} onChange={setFilters} />}
        footer={hasMore ? <PagedLoadMore state={state} onLoadMore={loadMore} /> : null}
      >
        <RecipeRows
          state={state}
          isFiltered={outputItem !== null || status !== undefined}
          onOpen={onOpen}
          onClearFilters={() => {
            setFilters(noRecipeFilters);
          }}
          onRetry={retry}
        />
      </PlanTableCard>
    </PageFrame>
  );
}

/** The recipes by output item, with the version orders may use and the newest one. */
export function RecipeListScreen({ grants, ...list }: RecipeListScreenProps) {
  if (!mayDo(grants, 'production.recipe.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <RecipeList {...list} />;
}
