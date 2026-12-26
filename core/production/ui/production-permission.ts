import type { ActionGrant } from '@loomtiq/ui/form';

/** Whether the grants of the signed-in person hold a permission, such as `production.recipe.view`. */
export function mayDo(grants: readonly ActionGrant[], permission: string): boolean {
  return grants.some(({ module, menu, actions }) =>
    actions.some((action) => `${module}.${menu}.${action}` === permission),
  );
}
