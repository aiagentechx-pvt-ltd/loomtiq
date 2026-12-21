import type { UnitLevel } from '@loomtiq/contracts';

/** One step of an as-of path. Hidden default units are included so the path is complete. */
export interface UnitPathNode {
  readonly id: string;
  readonly level: UnitLevel;
  readonly code: string | null;
  readonly name: string | null;
  readonly hidden: boolean;
}
