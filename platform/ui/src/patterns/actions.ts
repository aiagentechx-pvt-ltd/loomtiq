/** A session menu grant. The catalogue key is `module.menu.action`. */
export interface ActionGrant {
  readonly module: string;
  readonly menu: string;
  readonly actions: readonly string[];
}

export interface ScreenActions {
  readonly view: boolean;
  readonly create: boolean;
  readonly update: boolean;
  readonly deactivate: boolean;
}

export function screenActions(
  grants: readonly ActionGrant[],
  moduleName: string,
  menu: string,
): ScreenActions {
  const grant = grants.find((item) => item.module === moduleName && item.menu === menu);
  const names = new Set(grant?.actions ?? []);
  return {
    view: names.has('view'),
    create: names.has('create'),
    update: names.has('update'),
    deactivate: names.has('deactivate'),
  };
}

/** Open the record. A view-only grant still opens it, as a read-only form. */
export function canEditRow(actions: ScreenActions): boolean {
  return actions.view || actions.update;
}

/** Without update, the opened record cannot be saved. */
export function formIsReadOnly(actions: ScreenActions, mode: 'create' | 'edit'): boolean {
  return mode === 'edit' && !actions.update;
}
