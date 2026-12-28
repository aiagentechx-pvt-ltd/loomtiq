import type { ScoringRegistry } from '@loomtiq/quality';
import { GroupRegistry, type SettingsDeps } from '@loomtiq/settings';
import type { ResolvedQualityPack } from '../modules/quality-pack';
import { declaredGroups } from './groups';
import { orgHierarchy } from './org-hierarchy';
import { selectStandardsWithPlan, type StandardWithPlan } from './sampling-numbers';
import { selectStandardsWithLimits, type StandardWithLimits } from './standard-limits';

export interface DeclaredSettings {
  readonly settings: SettingsDeps;
  readonly standardsWithLimits: readonly StandardWithLimits[];
  readonly standardsWithPlan: readonly StandardWithPlan[];
}

/** The one settings registry, with the standards whose limits or sampling numbers a tenant may set. */
export function declaredSettings(
  standards: ResolvedQualityPack['standards'],
  scoringMethods: ScoringRegistry,
): DeclaredSettings {
  const standardsWithLimits = selectStandardsWithLimits(standards, scoringMethods);
  const standardsWithPlan = selectStandardsWithPlan(standards);
  return {
    settings: {
      registry: new GroupRegistry(declaredGroups(standardsWithLimits, standardsWithPlan)),
      hierarchy: orgHierarchy,
    },
    standardsWithLimits,
    standardsWithPlan,
  };
}
