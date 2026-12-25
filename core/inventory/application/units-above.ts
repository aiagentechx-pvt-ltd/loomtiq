import type { HandlingUnitNode } from '../infra/handling-unit-repository';

/** The unit a key sits in and every unit above it, outermost last. */
export function unitsAbove(
  handlingUnitId: string | null,
  units: ReadonlyMap<string, HandlingUnitNode>,
): HandlingUnitNode[] {
  const path: HandlingUnitNode[] = [];
  let nextId = handlingUnitId;
  while (nextId !== null && path.length <= units.size) {
    const unit = units.get(nextId);
    if (unit === undefined) {
      throw new Error(`Handling unit ${nextId} was not read with its tree.`);
    }
    path.push(unit);
    nextId = unit.parentHandlingUnitId;
  }
  return path;
}

/** The ids without repeats and without nulls. */
export function uniqueIds(ids: readonly (string | null)[]): string[] {
  return [...new Set(ids.flatMap((id) => (id === null ? [] : [id])))];
}
