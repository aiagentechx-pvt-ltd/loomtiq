import { useCallback, useState } from 'react';
import type { Recipe, RecipeVersion } from '@loomtiq/contracts';
import { EmptyState, ErrorState, LoadingState, type ActionGrant } from '@loomtiq/ui/form';
import { AccessDenied, PageFrame, type Crumb } from '@loomtiq/ui/shell';
import { itemText } from './item-text';
import type { ProductionApi } from './production-api';
import { mayDo } from './production-permission';
import { PublishDialog, type VersionStep } from './publish-dialog';
import { RecipeDetailCard } from './recipe-detail-card';
import { RecipeVersionActions } from './recipe-version-actions';
import { RecipeVersionForm, type RecipeWriting } from './recipe-version-form';
import { useRead } from './use-read';
import type { StartingVersion } from './use-save-recipe';

export interface RecipeScreenProps {
  api: Omit<ProductionApi, 'recipes'>;
  /** Without `production.recipe.view` the screen reads and shows nothing. */
  grants: readonly ActionGrant[];
  /** The signed-in person, who may not publish what they wrote. */
  personId: string;
  /** Without it no version can be written here: the person may not search the items. */
  writing?: RecipeWriting;
  recipeId: string;
  /** Where the crumb "Recipes" leads. */
  listHref: string;
  onCrumb: (href: string) => void;
}

interface RecipeViewProps extends Pick<RecipeScreenProps, 'api' | 'grants' | 'personId'> {
  recipe: Recipe;
  /** Absent when the person can write no version here. */
  onWrite?: (startsFrom: StartingVersion) => void;
  onChanged: () => void;
}

/** The versions of the recipe, with what the person may do with the one on show. */
function RecipeView({ recipe, api, grants, personId, onWrite, onChanged }: RecipeViewProps) {
  const [asked, setAsked] = useState<{ step: VersionStep; version: RecipeVersion } | null>(null);
  return (
    <>
      <RecipeDetailCard
        recipe={recipe}
        actionsOf={(version) => (
          <RecipeVersionActions
            version={version}
            grants={grants}
            personId={personId}
            onWrite={
              onWrite === undefined
                ? undefined
                : (overwrites) => {
                    onWrite({ recipe, version, overwrites });
                  }
            }
            onStep={(step) => {
              setAsked({ step, version });
            }}
          />
        )}
      />
      {asked === null ? null : (
        <PublishDialog
          api={api}
          step={asked.step}
          version={asked.version}
          onDone={onChanged}
          onClose={() => {
            setAsked(null);
          }}
        />
      )}
    </>
  );
}

function RecipePage(props: RecipeScreenProps) {
  const { api, grants, personId, writing, recipeId, listHref, onCrumb } = props;
  const load = useCallback(() => api.recipe(recipeId), [api, recipeId]);
  const { state, readAgain } = useRead(load);
  const [startsFrom, setStartsFrom] = useState<StartingVersion | null>(null);
  const recipe = state.kind === 'ready' ? state.value : null;
  const recipeName =
    recipe === null ? undefined : itemText(recipe.outputItem, recipe.outputVariant);
  const crumbs: Crumb[] = [
    { labelKey: 'nav.production' },
    { labelKey: 'production.recipes.title', href: listHref },
    recipeName === undefined ? { labelKey: 'production.recipe.title' } : { label: recipeName },
  ];
  const isWriting = startsFrom !== null && writing !== undefined;
  return (
    <PageFrame
      crumbs={crumbs}
      onCrumb={onCrumb}
      titleKey={startsFrom === null ? 'production.recipe.title' : formTitleKey(startsFrom)}
      titleVars={{ item: recipeName ?? '', number: startsFrom?.version.versionNumber ?? 0 }}
      detail={isWriting ? undefined : recipeName}
    >
      {state.kind === 'loading' ? <LoadingState /> : null}
      {state.kind === 'failed' ? (
        <ErrorState titleKey="production.recipe.error.load" onRetry={readAgain} />
      ) : null}
      {state.kind === 'ready' && recipe === null ? (
        <EmptyState kind="no-match" titleKey="production.recipe.notFound" />
      ) : null}
      {isWriting ? (
        <RecipeVersionForm
          {...writing}
          api={api}
          startsFrom={startsFrom}
          onCancel={() => {
            setStartsFrom(null);
          }}
          onSaved={() => {
            setStartsFrom(null);
            readAgain();
          }}
        />
      ) : null}
      {recipe === null || isWriting ? null : (
        <RecipeView
          key={recipe.recipeId}
          recipe={recipe}
          api={api}
          grants={grants}
          personId={personId}
          onWrite={writing === undefined ? undefined : setStartsFrom}
          onChanged={readAgain}
        />
      )}
    </PageFrame>
  );
}

function formTitleKey({ overwrites }: StartingVersion) {
  return overwrites ? 'production.recipeForm.title.draft' : 'production.recipeForm.title.version';
}

/** One recipe with all its versions. */
export function RecipeScreen(props: RecipeScreenProps) {
  if (!mayDo(props.grants, 'production.recipe.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <RecipePage {...props} />;
}
