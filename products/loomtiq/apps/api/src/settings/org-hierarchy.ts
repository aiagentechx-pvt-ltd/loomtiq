import type { HierarchyPort } from '@loomtiq/settings';
import { businessToday, unitPathAsOfTx } from '@loomtiq/org';

/** The settings resolver reads the organisation through this port. Platform never imports org. */
export const orgHierarchy: HierarchyPort = {
  async pathAsOf(tx, unitId, asOf) {
    const path = await unitPathAsOfTx(tx, unitId, asOf);
    return path.map((node) => ({
      id: node.id,
      level: node.level,
      hidden: node.hidden,
      name: node.name ?? node.code,
    }));
  },
  today: (tx, unitId, at) => businessToday(tx, unitId, at),
};
