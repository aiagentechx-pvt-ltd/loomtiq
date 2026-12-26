import { useCallback, useState } from 'react';
import {
  Button,
  PagedLoadMore,
  PlanTableCard,
  usePagedLoad,
  type ActionGrant,
} from '@loomtiq/ui/form';
import { AccessDenied, PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { ListRows } from './list-rows';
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
  /** Absent when no recipe can be written: the person may not search the items. */
  onNew?: () => void;
}

function RecipeList({ api, grants, findItems, onOpen, onNew }: RecipeListScreenProps) {
  const t = useMessages();
  const [filters, setFilters] = useState<RecipeFilterValues>(noRecipeFilters);
  const { outputItem, status } = filters;
  const fetchPage = useCallback(
    (pageToken: string | undefined) =>
      api.recipes({ outputItemId: outputItem?.id, status, pageSize: PAGE_SIZE, pageToken }),
    [api, outputItem, status],
  );
  const { state, loadMore, retry } = usePagedLoad(fetchPage);
  const hasMore = state.kind === 'ready' && state.nextPageToken !== null;

  return (
    <PageFrame
      crumbs={recipeListCrumbs}
      titleKey="production.recipes.title"
      subtitle={t('production.recipes.subtitle')}
      actions={
        onNew !== undefined && mayDo(grants, 'production.recipe.save') ? (
          <Button primary onClick={onNew}>
            {t('production.recipes.new')}
          </Button>
        ) : null
      }
    >
      <PlanTableCard
        label={t('production.recipes.title')}
        toolbar={<RecipeFilters values={filters} findItems={findItems} onChange={setFilters} />}
        footer={hasMore ? <PagedLoadMore state={state} onLoadMore={loadMore} /> : null}
      >
        <ListRows
          state={state}
          words={{
            error: 'production.recipes.error.load',
            empty: 'production.recipes.empty',
            emptyFiltered: 'production.recipes.empty.filtered',
          }}
          isFiltered={outputItem !== null || status !== undefined}
          onClearFilters={() => {
            setFilters(noRecipeFilters);
          }}
          onRetry={retry}
        >
          {(rows) => <RecipeTable rows={rows} onOpen={onOpen} />}
        </ListRows>
      </PlanTableCard>
    </PageFrame>
  );
}

/** The recipes by output item, with the version orders may use and the newest one. */
export function RecipeListScreen(props: RecipeListScreenProps) {
  if (!mayDo(props.grants, 'production.recipe.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <RecipeList {...props} />;
}
