import { inspectionErrors } from '@loomtiq/contracts';
import { acceptanceCountMethod } from './acceptance-count-method';
import { characteristicLimitsMethod } from './characteristic-limits-method';
import type { ScoringMethod } from './method';

export class DuplicateScoringMethodError extends Error {
  readonly code = 'scoring_method_already_registered';

  constructor(readonly methodKey: string) {
    super(`A scoring method with key "${methodKey}" is already registered.`);
  }
}

export class UnknownScoringMethodError extends Error {
  readonly code = inspectionErrors.unknownScoringMethod.code;

  constructor(readonly methodKey: string) {
    super(`${inspectionErrors.unknownScoringMethod.message} Key: "${methodKey}".`);
  }
}

export interface ScoringRegistry {
  readonly register: (method: ScoringMethod) => void;
  readonly get: (methodKey: string) => ScoringMethod;
}

/** A registry that already holds the methods core ships. The host registers an edition's methods in it. */
export function createScoringRegistry(): ScoringRegistry {
  const methodsByKey = new Map(
    [acceptanceCountMethod, characteristicLimitsMethod].map((method) => [method.key, method]),
  );
  return {
    register(method) {
      if (methodsByKey.has(method.key)) {
        throw new DuplicateScoringMethodError(method.key);
      }
      methodsByKey.set(method.key, method);
    },
    get(methodKey) {
      const method = methodsByKey.get(methodKey);
      if (method === undefined) {
        throw new UnknownScoringMethodError(methodKey);
      }
      return method;
    },
  };
}
