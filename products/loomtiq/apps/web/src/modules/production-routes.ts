import type { WebRoute } from './registry';

const RECIPE_VIEW = 'production.recipe.view';
const ORDER_VIEW = 'production.order.view';

// registry.ts is at its max-lines limit; the production routes are listed here. A plan without the
// module gives nobody its permissions, so the group and the pages vanish with them (ADR-0039 D7).
// `alsoNeeds` names the view permission again: a person with another action alone sees no record.
export const productionRoutes: readonly WebRoute[] = [
  {
    path: 'production/recipes',
    permission: RECIPE_VIEW,
    alsoNeeds: [RECIPE_VIEW],
    nav: { group: 'production', link: 'recipes' },
    title: { moduleKey: 'nav.production', screenKey: 'nav.production.recipes' },
    ownsFrame: true,
    lazy: () => import('./production/recipes-page'),
  },
  {
    path: 'production/recipes/*',
    href: 'production/recipes',
    permission: RECIPE_VIEW,
    alsoNeeds: [RECIPE_VIEW],
    parent: 'production/recipes',
    createCrumbKey: 'production.recipeForm.title.new',
    title: { moduleKey: 'nav.production', screenKey: 'nav.production.recipes' },
    ownsFrame: true,
    lazy: () => import('./production/recipe-page'),
  },
  {
    path: 'production/orders',
    permission: ORDER_VIEW,
    alsoNeeds: [ORDER_VIEW],
    nav: { group: 'production', link: 'orders' },
    title: { moduleKey: 'nav.production', screenKey: 'nav.production.orders' },
    ownsFrame: true,
    lazy: () => import('./production/orders-page'),
  },
  {
    path: 'production/orders/*',
    href: 'production/orders',
    permission: ORDER_VIEW,
    alsoNeeds: [ORDER_VIEW],
    parent: 'production/orders',
    createCrumbKey: 'production.orderForm.title.new',
    title: { moduleKey: 'nav.production', screenKey: 'nav.production.orders' },
    ownsFrame: true,
    lazy: () => import('./production/order-page'),
  },
];
