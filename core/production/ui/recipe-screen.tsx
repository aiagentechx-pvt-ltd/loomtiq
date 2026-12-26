import { useCallback, useState } from 'react';
import type { RecipeVersion } from '@loomtiq/contracts';
import type { ActionGrant } from '@loomtiq/ui/form';
import { AccessDenied, PageFrame, type Crumb } from '@loomtiq/ui/shell';
import { itemText } from './item-text';
import type { ProductionApi } from './production-api';
import { mayDo } from './production-permission';
import { PublishDialog, type VersionStep } from './publish-dialog';
import { RecipeDetailCard, type RecipeDetailCardProps } from './recipe-detail-card';
import { RecordReadState } from './record-read-state';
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

interface RecipeViewProps
  extends
    Pick<RecipeScreenProps, 'api' | 'grants' | 'personId'>,
    Omit<RecipeDetailCardProps, 'actionsOf'> {
  /** Absent when the person can write no version here. */
  onWrite?: (startsFrom: StartingVersion) => void;
  onChanged: () => void;
}

/** The versions of the recipe, with what the person may do with the one on show. */
function RecipeView(props: RecipeViewProps) {
  const { recipe, chosenId, onChoose, api, grants, personId, onWrite, onChanged } = props;
  const [asked, setAsked] = useState<{ step: VersionStep; version: RecipeVersion } | null>(null);
  return (
    <>
      <RecipeDetailCard
        recipe={recipe}
        chosenId={chosenId}
        onChoose={onChoose}
        actionsOf={(version) => (
          <RecipeVersionActions
            version={version}
            grants={grants}
            personId={personId}
            writing={
              onWrite && {
                onEditDraft: () => {
                  onWrite({ recipe, version, overwrites: true });
                },
                onNewVersion: () => {
                  onWrite({ recipe, version, overwrites: false });
                },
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
          onChanged={onChanged}
          onClose={() => {
            setAsked(null);
          }}
        />
      )}
    </>
  );
}

/** `listHref` is absent on a form: its crumb would leave past Cancel, which asks first. */
function crumbsOf(listHref: string | undefined, recipeName: string | undefined): Crumb[] {
  return [
    { labelKey: 'nav.production' },
    { labelKey: 'production.recipes.title', href: listHref },
    recipeName === undefined ? { labelKey: 'production.recipe.title' } : { label: recipeName },
  ];
}

function RecipePage(props: RecipeScreenProps) {
  const { api, grants, personId, writing, recipeId, listHref, onCrumb } = props;
  const load = useCallback(() => api.recipe(recipeId), [api, recipeId]);
  const { state, readAgain } = useRead(load);
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [startsFrom, setStartsFrom] = useState<StartingVersion | null>(null);
  const recipe = state.kind === 'ready' ? state.value : null;
  const recipeName =
    recipe === null ? undefined : itemText(recipe.outputItem, recipe.outputVariant);
  const leaveForm = () => {
    setStartsFrom(null);
    // Also after Cancel: a refused save may mean that someone else changed the version.
    readAgain();
  };
  const isWriting = startsFrom !== null && writing !== undefined;
  return (
    <PageFrame
      crumbs={crumbsOf(isWriting ? undefined : listHref, recipeName)}
      onCrumb={onCrumb}
      titleKey={startsFrom === null ? 'production.recipe.title' : formTitleKey(startsFrom)}
      titleVars={{ item: recipeName ?? '', number: startsFrom?.version.versionNumber ?? 0 }}
      detail={isWriting ? undefined : recipeName}
    >
      <RecordReadState
        state={state}
        errorKey="production.recipe.error.load"
        notFoundKey="production.recipe.notFound"
        onRetry={readAgain}
      />
      {isWriting ? (
        <RecipeVersionForm
          {...writing}
          api={api}
          startsFrom={startsFrom}
          onCancel={leaveForm}
          onSaved={() => {
            // The version just written is the newest one.
            setChosenId(null);
            leaveForm();
          }}
        />
      ) : null}
      {recipe === null || isWriting ? null : (
        <RecipeView
          key={recipe.recipeId}
          recipe={recipe}
          chosenId={chosenId}
          onChoose={setChosenId}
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
