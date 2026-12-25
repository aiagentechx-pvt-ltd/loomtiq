import type { ActionGrant } from '@loomtiq/ui/form';

/** The menus of the module whose actions decide what its screens show and offer. */
type ProductionMenu = 'recipe' | 'order' | 'dispensing';

export interface ProductionAction {
  menu: ProductionMenu;
  action: string;
}

/** Whether the grants of the signed-in person hold this action of the module. */
export function mayDo(grants: readonly ActionGrant[], { menu, action }: ProductionAction): boolean {
  return grants.some(
    (grant) =>
      grant.module === 'production' && grant.menu === menu && grant.actions.includes(action),
  );
}
