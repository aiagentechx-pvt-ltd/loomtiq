import type { PolicyField } from './policy-groups';
import type { PolicyPatchValues } from './policy-api';

/** A changed value, or null to remove this level's override so the level above applies. */
export type Draft = Record<string, number | boolean | null>;

const WHOLE_NUMBER_CEILING = Number.MAX_SAFE_INTEGER;

/** The range a number is held to: the field's own, or any whole number from 0. */
function rangeOf(field: PolicyField): { readonly min: number; readonly max: number } {
  return field.range ?? { min: 0, max: WHOLE_NUMBER_CEILING };
}

export function fieldProblem(field: PolicyField, value: number | boolean | null): boolean {
  if (field.kind !== 'number' || typeof value !== 'number') {
    return false;
  }
  // An emptied number field is NaN, which is not a whole number either.
  if (!Number.isInteger(value)) {
    return true;
  }
  const { min, max } = rangeOf(field);
  return value < min || value > max;
}

/** `{ 'password.minLength': 10 }` becomes `{ password: { minLength: 10 } }`, as `PolicyValues` is nested. */
export function nestValues(draft: Draft): PolicyPatchValues {
  const nested: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(draft)) {
    const [head, tail] = name.split('.', 2) as [string, string | undefined];
    if (tail === undefined) {
      nested[head] = value;
    } else {
      const group = (nested[head] ?? {}) as Record<string, unknown>;
      group[tail] = value;
      nested[head] = group;
    }
  }
  return nested as PolicyPatchValues;
}

/** The API names a refused value by its request path, such as `values.password.minLength`. */
export function rowName(field: string): string {
  return field.startsWith('values.') ? field.slice('values.'.length) : field;
}
