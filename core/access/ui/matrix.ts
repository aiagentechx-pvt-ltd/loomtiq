import type { PermissionChoice } from './admin-api';

/** Columns of the role matrix, left to right. */
export const MATRIX_ACTIONS = [
  'save',
  'view',
  'edit',
  'cancel',
  'approve',
  'print',
  'export',
] as const;

export type MatrixAction = (typeof MATRIX_ACTIONS)[number];

/** Row groups of the role matrix, top to bottom. */
export const MATRIX_GROUPS = ['master', 'transaction', 'report', 'setup'] as const;

export type MatrixGroup = (typeof MATRIX_GROUPS)[number];

/** A report screen is read, printed, or exported. The catalogue enforces the same rule. */
const REPORT_ACTIONS: readonly MatrixAction[] = ['view', 'print', 'export'];

export type MatrixCell =
  /** The catalogue offers this action on this screen. */
  | { kind: 'key'; key: string }
  /** The screen's group forbids the action, as for save on a report. */
  | { kind: 'not-apply' }
  /** The group allows the action but this screen has no such key. */
  | { kind: 'not-offered' };

export interface MatrixScreen {
  module: string;
  menu: string;
  label: string;
  group: MatrixGroup;
  cells: Record<MatrixAction, MatrixCell>;
}

export interface MatrixModule {
  module: string;
  label: string;
  /** Only groups that hold a screen. */
  groups: { group: MatrixGroup; screens: MatrixScreen[] }[];
}

/** Registered modules only, each with its screens under Master, Transaction, Reports, Setup. */
export function buildMatrix(catalogue: readonly PermissionChoice[]): MatrixModule[] {
  const screens = new Map<string, MatrixScreen>();
  const modules = new Map<string, string>();
  for (const item of catalogue) {
    if (!isMatrixAction(item.action)) {
      continue;
    }
    modules.set(item.module, item.moduleLabel);
    const id = `${item.module}.${item.menu}`;
    let screen = screens.get(id);
    if (!screen) {
      screen = {
        module: item.module,
        menu: item.menu,
        label: item.menuLabel,
        group: item.group,
        cells: emptyCells(item.group),
      };
      screens.set(id, screen);
    }
    screen.cells[item.action] = { kind: 'key', key: item.key };
  }
  return [...modules.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([module, label]) => ({
      module,
      label,
      groups: MATRIX_GROUPS.map((group) => ({
        group,
        screens: [...screens.values()]
          .filter((screen) => screen.module === module && screen.group === group)
          .sort((left, right) => left.label.localeCompare(right.label)),
      })).filter((entry) => entry.screens.length > 0),
    }));
}

function emptyCells(group: MatrixGroup): Record<MatrixAction, MatrixCell> {
  const cells = {} as Record<MatrixAction, MatrixCell>;
  for (const action of MATRIX_ACTIONS) {
    cells[action] =
      group === 'report' && !REPORT_ACTIONS.includes(action)
        ? { kind: 'not-apply' }
        : { kind: 'not-offered' };
  }
  return cells;
}

function isMatrixAction(action: string): action is MatrixAction {
  return (MATRIX_ACTIONS as readonly string[]).includes(action);
}

export interface ScreenChange {
  module: string;
  menu: string;
  label: string;
  added: MatrixAction[];
  removed: MatrixAction[];
}

export interface GrantDiff {
  /** One entry per screen with at least one changed box, in matrix order. */
  screens: ScreenChange[];
  /** Changed boxes in all. */
  count: number;
  /** Keys whose box differs from the saved role. */
  keys: ReadonlySet<string>;
}

/** What differs between the saved keys and the keys on screen. Keys outside the catalogue are ignored. */
export function diffGrants(
  catalogue: readonly PermissionChoice[],
  saved: readonly string[],
  draft: readonly string[],
): GrantDiff {
  const before = new Set(saved);
  const after = new Set(draft);
  const screens: ScreenChange[] = [];
  const keys = new Set<string>();
  for (const module of buildMatrix(catalogue)) {
    for (const { screens: rows } of module.groups) {
      for (const row of rows) {
        const added: MatrixAction[] = [];
        const removed: MatrixAction[] = [];
        for (const action of MATRIX_ACTIONS) {
          const cell = row.cells[action];
          if (cell.kind !== 'key') {
            continue;
          }
          const was = before.has(cell.key);
          const now = after.has(cell.key);
          if (!was && now) {
            added.push(action);
            keys.add(cell.key);
          } else if (was && !now) {
            removed.push(action);
            keys.add(cell.key);
          }
        }
        if (added.length > 0 || removed.length > 0) {
          screens.push({ module: row.module, menu: row.menu, label: row.label, added, removed });
        }
      }
    }
  }
  return { screens, count: keys.size, keys };
}

/** Sorted copy with one key switched on or off. */
export function withKey(keys: readonly string[], key: string, on: boolean): string[] {
  const next = new Set(keys);
  if (on) {
    next.add(key);
  } else {
    next.delete(key);
  }
  return [...next].sort();
}

/** Keys the catalogue still offers, in sorted order. Grants for a retired key are not shown or sent. */
export function knownKeys(
  catalogue: readonly PermissionChoice[],
  keys: readonly string[],
): string[] {
  const offered = new Set(catalogue.map((item) => item.key));
  return [...new Set(keys.filter((key) => offered.has(key)))].sort();
}

/** The actions a screen shows in the menu with: a screen is hidden when none is ticked. */
export function screenIsVisible(row: MatrixScreen, keys: ReadonlySet<string>): boolean {
  return MATRIX_ACTIONS.some((action) => {
    const cell = row.cells[action];
    return cell.kind === 'key' && keys.has(cell.key);
  });
}
