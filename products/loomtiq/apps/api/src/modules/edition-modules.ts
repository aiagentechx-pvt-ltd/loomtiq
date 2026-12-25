import { fourPointMethod } from '@loomtiq/fabric-inspection';
import { createScoringRegistry, type ScoringMethod, type ScoringRegistry } from '@loomtiq/quality';
import type { Edition } from './edition';

/** An industry's own module, with what the host registers from its `index.ts`. */
interface EditionModule {
  readonly key: string;
  readonly scoringMethods: readonly ScoringMethod[];
}

/** The modules each industry switches on (ADR-0035 D2). An industry with no row runs on its pack alone. */
const modulesByIndustry: Readonly<Record<string, readonly EditionModule[]>> = {
  apparel: [{ key: 'fabric-inspection', scoringMethods: [fourPointMethod] }],
};

/** Core's own methods and those of the modules the edition's industry switches on. */
export function editionScoringMethods({ industry }: Edition): ScoringRegistry {
  const registry = createScoringRegistry();
  (modulesByIndustry[industry.id] ?? [])
    .flatMap(({ scoringMethods }) => scoringMethods)
    .forEach((method) => registry.register(method));
  return registry;
}
