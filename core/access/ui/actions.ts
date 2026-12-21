import type { ActionGrant, ScreenActions } from '@loomtiq/ui/form';

/**
 * The shared screen pattern looks for create, update, and deactivate. Here
 * `save` creates, and `edit` changes a record and also deactivates or
 * reactivates it. View opens the screen.
 */
export function accessScreenActions(
  grants: readonly ActionGrant[],
  menu: 'users' | 'roles' | 'notices' | 'devices',
): ScreenActions {
  const grant = grants.find((item) => item.module === 'access' && item.menu === menu);
  const names = new Set(grant?.actions ?? []);
  return {
    view: names.has('view'),
    create: names.has('save'),
    update: names.has('edit'),
    deactivate: names.has('edit'),
  };
}
