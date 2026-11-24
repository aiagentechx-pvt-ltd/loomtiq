import type { AppDatabase } from '@loomtiq/db';
import type { HierarchyNode, HierarchyPort } from '../src';

export interface FakeUnit {
  readonly id: string;
  readonly level: string;
  readonly parent: string | null;
  readonly hidden?: boolean;
  readonly name?: string;
}

/** A hierarchy held in memory. The resolver's port is all platform knows about the organisation. */
export function fakeHierarchy(
  units: readonly FakeUnit[],
  today = new Date().toISOString().slice(0, 10),
): HierarchyPort {
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  return {
    pathAsOf(_tx: AppDatabase, unitId: string): Promise<readonly HierarchyNode[]> {
      const path: HierarchyNode[] = [];
      let current = byId.get(unitId);
      while (current) {
        path.push({
          id: current.id,
          level: current.level,
          hidden: current.hidden ?? false,
          name: current.name ?? current.id,
        });
        current = current.parent ? byId.get(current.parent) : undefined;
      }
      return Promise.resolve(path);
    },
    today: () => Promise.resolve(today),
  };
}
