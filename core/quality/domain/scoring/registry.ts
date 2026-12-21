import { inspectionErrors } from '@loomtiq/contracts';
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

export function createScoringRegistry(): ScoringRegistry {
  const methodsByKey = new Map<string, ScoringMethod>();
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
