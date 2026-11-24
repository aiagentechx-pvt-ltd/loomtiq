const NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;

/** The actions a key may carry, in the order a role matrix lists them. */
export const PERMISSION_ACTIONS = [
  'save',
  'view',
  'edit',
  'cancel',
  'approve',
  'print',
  'export',
] as const;

export type PermissionAction = (typeof PERMISSION_ACTIONS)[number];

/** Where a screen sits under its module: Module > group > screen. */
export const PERMISSION_GROUPS = ['master', 'transaction', 'report', 'setup'] as const;

export type PermissionGroup = (typeof PERMISSION_GROUPS)[number];

export const DEFAULT_PERMISSION_GROUP: PermissionGroup = 'setup';

/** A report screen is read, printed, or exported. It is never written, cancelled, or approved. */
export const REPORT_ACTIONS: readonly PermissionAction[] = ['view', 'print', 'export'];

/** Whether `group` allows `action`. Every group allows every known action except `report`. */
export function groupAllowsAction(group: PermissionGroup, action: string): boolean {
  if (group === 'report') {
    return (REPORT_ACTIONS as readonly string[]).includes(action);
  }
  return (PERMISSION_ACTIONS as readonly string[]).includes(action);
}

/**
 * One menu action a module contributes. The key is `module.menu.action`, where
 * `menu` is the screen. `group`, `menuLabel`, and `moduleLabel` are optional.
 */
export interface PermissionDefinition {
  readonly module: string;
  readonly menu: string;
  readonly action: string;
  readonly label: string;
  /** Default `setup`. Every action of one screen must carry the same group. */
  readonly group?: PermissionGroup;
  /** Screen name for a role matrix. Defaults to the screen id in words. */
  readonly menuLabel?: string;
  /** Module name for a role matrix. Defaults to the module id in words. */
  readonly moduleLabel?: string;
  /**
   * A key that system callers hold and people are never granted. It is
   * checkable like any other key, but it is left out of menus and out of
   * `grantable()`, so no role can carry it. Default `false`.
   */
  readonly internal?: boolean;
}

/** A definition with its optional fields filled in. */
export interface RegisteredPermission extends PermissionDefinition {
  readonly group: PermissionGroup;
  readonly menuLabel: string;
  readonly moduleLabel: string;
  readonly internal: boolean;
}

export interface MenuGrant {
  readonly module: string;
  readonly menu: string;
  readonly group: PermissionGroup;
  readonly actions: readonly string[];
}

export function permissionKey(
  permission: Pick<PermissionDefinition, 'module' | 'menu' | 'action'>,
): string {
  return `${permission.module}.${permission.menu}.${permission.action}`;
}

export class PermissionCatalogue {
  private readonly items = new Map<string, RegisteredPermission>();
  private readonly screenGroups = new Map<string, PermissionGroup>();

  register(permissions: readonly PermissionDefinition[]): void {
    for (const permission of permissions) {
      assertName(permission.module, 'module');
      assertName(permission.menu, 'menu');
      assertName(permission.action, 'action');
      if (permission.label.trim() === '') {
        throw new Error('A permission label is required.');
      }
      const key = permissionKey(permission);
      const group = permission.group ?? DEFAULT_PERMISSION_GROUP;
      if (!(PERMISSION_GROUPS as readonly string[]).includes(group)) {
        throw new Error(`Permission ${key} has an unknown group "${group}".`);
      }
      if (!(PERMISSION_ACTIONS as readonly string[]).includes(permission.action)) {
        throw new Error(
          `Permission ${key} has an unknown action "${permission.action}". Use ${PERMISSION_ACTIONS.join(', ')}.`,
        );
      }
      if (!groupAllowsAction(group, permission.action)) {
        throw new Error(
          `Permission ${key} is in the ${group} group, which allows only ${REPORT_ACTIONS.join(', ')}.`,
        );
      }
      const registered: RegisteredPermission = {
        module: permission.module,
        menu: permission.menu,
        action: permission.action,
        label: permission.label,
        group,
        menuLabel: permission.menuLabel?.trim() || inWords(permission.menu),
        moduleLabel: permission.moduleLabel?.trim() || inWords(permission.module),
        internal: permission.internal === true,
      };
      const existing = this.items.get(key);
      if (existing) {
        if (!sameDefinition(existing, registered, permission)) {
          throw new Error(`Permission ${key} is already registered.`);
        }
        continue;
      }
      const screen = `${permission.module}.${permission.menu}`;
      const screenGroup = this.screenGroups.get(screen);
      if (screenGroup !== undefined && screenGroup !== group) {
        throw new Error(
          `Screen ${screen} is registered in the ${screenGroup} group, so ${key} cannot be in ${group}.`,
        );
      }
      this.screenGroups.set(screen, group);
      this.items.set(key, registered);
    }
  }

  has(key: string): boolean {
    return this.items.has(key);
  }

  list(): readonly RegisteredPermission[] {
    return [...this.items.values()].sort((left, right) =>
      permissionKey(left).localeCompare(permissionKey(right)),
    );
  }

  /** The keys a role may carry: every registered key except internal ones. */
  grantable(): readonly RegisteredPermission[] {
    return this.list().filter((permission) => !permission.internal);
  }

  /** True for a registered key that only system callers hold. */
  isInternal(key: string): boolean {
    return this.items.get(key)?.internal === true;
  }

  /**
   * One entry per screen on which the user holds any action, so a screen
   * shows in the menu with a single box ticked and a module shows when any of
   * its screens does. Granted keys that are not in the catalogue are omitted.
   */
  menus(granted: ReadonlySet<string>): readonly MenuGrant[] {
    const grouped = new Map<
      string,
      { module: string; menu: string; group: PermissionGroup; actions: string[] }
    >();
    for (const key of granted) {
      const permission = this.items.get(key);
      if (!permission || permission.internal) {
        continue;
      }
      const groupKey = `${permission.module}.${permission.menu}`;
      const group = grouped.get(groupKey) ?? {
        module: permission.module,
        menu: permission.menu,
        group: permission.group,
        actions: [],
      };
      group.actions.push(permission.action);
      grouped.set(groupKey, group);
    }
    return [...grouped.values()]
      .map((group) => ({
        module: group.module,
        menu: group.menu,
        group: group.group,
        actions: [...group.actions].sort(),
      }))
      .sort(
        (left, right) =>
          left.module.localeCompare(right.module) || left.menu.localeCompare(right.menu),
      );
  }
}

/** A repeat registration may restate the key. A different label or group is a clash. */
function sameDefinition(
  existing: RegisteredPermission,
  next: RegisteredPermission,
  given: PermissionDefinition,
): boolean {
  return (
    existing.label === next.label &&
    existing.group === next.group &&
    existing.internal === next.internal &&
    (given.menuLabel === undefined || existing.menuLabel === next.menuLabel) &&
    (given.moduleLabel === undefined || existing.moduleLabel === next.moduleLabel)
  );
}

function inWords(id: string): string {
  const words = id.replace(/-/g, ' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function assertName(value: string, label: string): void {
  if (!NAME.test(value)) {
    throw new Error(`Permission ${label} "${value}" must be kebab-case.`);
  }
}
