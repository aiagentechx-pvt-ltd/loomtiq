import type { WebRoute } from './registry';

// registry.ts is at its max-lines limit; the production routes are listed here. A plan without the
// module gives nobody its permissions, so the group and the pages vanish with them (ADR-0039 D7).
// `alsoNeeds` names the view permission again: a person with another action alone sees no record.
export const productionRoutes: readonly WebRoute[] = [
  {
    path: 'production/recipes',
    permission: 'production.recipe.view',
    alsoNeeds: ['production.recipe.view'],
    nav: { group: 'production', link: 'recipes' },
    title: { moduleKey: 'nav.production', screenKey: 'nav.production.recipes' },
    ownsFrame: true,
    lazy: () => import('./production/recipes-page'),
  },
  {
    path: 'production/recipes/*',
    href: 'production/recipes',
    permission: 'production.recipe.view',
    alsoNeeds: ['production.recipe.view'],
    parent: 'production/recipes',
    createCrumbKey: 'production.recipeForm.title.new',
    title: { moduleKey: 'nav.production', screenKey: 'nav.production.recipes' },
    ownsFrame: true,
    lazy: () => import('./production/recipe-page'),
  },
  {
    path: 'production/orders',
    permission: 'production.order.view',
    alsoNeeds: ['production.order.view'],
    nav: { group: 'production', link: 'orders' },
    title: { moduleKey: 'nav.production', screenKey: 'nav.production.orders' },
    ownsFrame: true,
    lazy: () => import('./production/orders-page'),
  },
  {
    path: 'production/orders/*',
    href: 'production/orders',
    permission: 'production.order.view',
    alsoNeeds: ['production.order.view'],
    parent: 'production/orders',
    createCrumbKey: 'production.orderForm.title.new',
    title: { moduleKey: 'nav.production', screenKey: 'nav.production.orders' },
    ownsFrame: true,
    lazy: () => import('./production/order-page'),
  },
];
