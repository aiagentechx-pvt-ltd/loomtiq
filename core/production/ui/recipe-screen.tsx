import { useCallback } from 'react';
import { EmptyState, ErrorState, LoadingState, type ActionGrant } from '@loomtiq/ui/form';
import { AccessDenied, PageFrame, type Crumb } from '@loomtiq/ui/shell';
import { itemText } from './item-text';
import type { ProductionApi } from './production-api';
import { mayDo } from './production-permission';
import { RecipeDetailCard } from './recipe-detail-card';
import { useRecord } from './use-record';

export interface RecipeScreenProps {
  api: Pick<ProductionApi, 'recipe'>;
  /** Without `production.recipe.view` the screen reads and shows nothing. */
  grants: readonly ActionGrant[];
  recipeId: string;
  /** Where the crumb "Recipes" leads. */
  listHref: string;
  onCrumb: (href: string) => void;
}

function RecipePage({ api, recipeId, listHref, onCrumb }: Omit<RecipeScreenProps, 'grants'>) {
  const load = useCallback(() => api.recipe(recipeId), [api, recipeId]);
  const { state, readAgain } = useRecord(load);
  const recipe = state.kind === 'ready' ? state.value : null;
  const crumbs: Crumb[] = [
    { labelKey: 'nav.production' },
    { labelKey: 'production.recipes.title', href: listHref },
    { labelKey: 'production.recipe.title' },
  ];
  return (
    <PageFrame
      crumbs={crumbs}
      onCrumb={onCrumb}
      titleKey="production.recipe.title"
      detail={recipe === null ? undefined : itemText(recipe.outputItem, recipe.outputVariant)}
    >
      {state.kind === 'loading' ? <LoadingState /> : null}
      {state.kind === 'failed' ? (
        <ErrorState titleKey="production.recipe.error.load" onRetry={readAgain} />
      ) : null}
      {state.kind === 'ready' && recipe === null ? (
        <EmptyState kind="no-match" titleKey="production.recipe.notFound" />
      ) : null}
      {recipe === null ? null : <RecipeDetailCard key={recipe.recipeId} recipe={recipe} />}
    </PageFrame>
  );
}

/** One recipe with all its versions. */
export function RecipeScreen({ grants, ...page }: RecipeScreenProps) {
  if (!mayDo(grants, { menu: 'recipe', action: 'view' })) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <RecipePage {...page} />;
}
