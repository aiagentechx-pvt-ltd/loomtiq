import type { ActionGrant } from '@loomtiq/ui/form';
import { AccessDenied, PageFrame } from '@loomtiq/ui/shell';
import type { ProductionApi } from './production-api';
import { mayDo } from './production-permission';
import { RecipeVersionForm, type RecipeWriting } from './recipe-version-form';

export interface NewRecipeScreenProps extends RecipeWriting {
  api: Pick<ProductionApi, 'saveRecipeVersion'>;
  /** Without `production.recipe.save` the screen shows no form. */
  grants: readonly ActionGrant[];
  /** Where Cancel leads. */
  listHref: string;
  onNavigate: (href: string) => void;
  onSaved: (recipeId: string) => void;
}

/** Writes the first version of a recipe. */
export function NewRecipeScreen(props: NewRecipeScreenProps) {
  const { grants, listHref, onNavigate, ...form } = props;
  if (!mayDo(grants, 'production.recipe.save')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <PageFrame
      crumbs={[
        { labelKey: 'nav.production' },
        // No link: it would leave past Cancel, which asks first and stays off while a save is unknown.
        { labelKey: 'production.recipes.title' },
        { labelKey: 'production.recipeForm.title.new' },
      ]}
      titleKey="production.recipeForm.title.new"
    >
      <RecipeVersionForm
        {...form}
        startsFrom={null}
        onCancel={() => {
          onNavigate(listHref);
        }}
      />
    </PageFrame>
  );
}
