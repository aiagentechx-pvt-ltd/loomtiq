import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryProductionApi } from './memory-production-api';
import { NewRecipeScreen } from './new-recipe-screen';
import { productionSampleIds, sampleItems, sampleRecipes, sampleUnits } from './production-sample';
import { RecipeListScreen } from './recipe-list-screen';
import { RecipeScreen } from './recipe-screen';

const api = new MemoryProductionApi(sampleRecipes);
const writeGrants = [
  { module: 'production', menu: 'recipe', actions: ['view', 'save', 'approve'] },
];
const writing = {
  findItems: () => Promise.resolve(sampleItems),
  loadUnits: () => Promise.resolve(sampleUnits),
};
const viewGrants = [{ module: 'production', menu: 'recipe', actions: ['view'] }];

const meta = {
  title: 'Production/Recipes',
  component: RecipeListScreen,
  args: {
    api,
    grants: viewGrants,
    findItems: () => Promise.resolve(sampleItems),
    onOpen: () => undefined,
  },
} satisfies Meta<typeof RecipeListScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

/** Each recipe with the version orders may use and its newest one. */
export const List: Story = {};

/** Nobody has written a recipe yet. */
export const Empty: Story = { args: { api: new MemoryProductionApi() } };

/** The recipes could not be read. */
export const Failed: Story = {
  args: { api: { recipes: () => Promise.reject(new Error('down')) } },
};

/** The person has no permission to see recipes. */
export const NoAccess: Story = { args: { grants: [] } };

/** One recipe by percentage, with two versions. */
export const OneRecipe: Story = {
  render: () => (
    <RecipeScreen
      api={api}
      grants={viewGrants}
      personId={productionSampleIds.author}
      recipeId={productionSampleIds.mixRecipe}
      listHref="/production/recipes"
      onCrumb={() => undefined}
    />
  ),
};

/** The author sees why they may not publish their own draft. */
export const OwnDraft: Story = {
  render: () => (
    <RecipeScreen
      api={api}
      grants={writeGrants}
      personId={productionSampleIds.author}
      writing={writing}
      recipeId={productionSampleIds.mixRecipe}
      listHref="/production/recipes"
      onCrumb={() => undefined}
    />
  ),
};

/** The first version of a new recipe. */
export const NewRecipe: Story = {
  render: () => (
    <NewRecipeScreen
      {...writing}
      api={api}
      grants={writeGrants}
      listHref="/production/recipes"
      onNavigate={() => undefined}
      onSaved={() => undefined}
    />
  ),
};
