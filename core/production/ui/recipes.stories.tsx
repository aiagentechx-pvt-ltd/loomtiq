import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryProductionApi } from './memory-production-api';
import { productionSampleIds, sampleItems, sampleRecipes } from './production-sample';
import { RecipeListScreen } from './recipe-list-screen';
import { RecipeScreen } from './recipe-screen';

const api = new MemoryProductionApi(sampleRecipes);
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
      recipeId={productionSampleIds.mixRecipe}
      listHref="/production/recipes"
      onCrumb={() => undefined}
    />
  ),
};
