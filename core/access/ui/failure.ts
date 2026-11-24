import { translate } from '@loomtiq/ui/shell';
import type { AdminFailure } from './admin-api';

/** Field messages the text form does not own become the summary the person reads. */
export function presentFailure(
  failure: AdminFailure,
  knownFields: readonly string[],
): AdminFailure {
  if (failure.code === 'AUTH-010') {
    return {
      code: failure.code,
      message: translate('access.auth.inactive', { code: failure.code }),
    };
  }
  const known = new Set(knownFields);
  const attached = (failure.fields ?? []).filter((field) => known.has(field.field));
  const rest = (failure.fields ?? []).filter((field) => !known.has(field.field));
  if (attached.length === 0) {
    const message =
      rest.length > 0 ? rest.map((field) => field.message).join(' ') : failure.message;
    return { code: failure.code, message };
  }
  return {
    code: failure.code,
    message: rest.length > 0 ? rest.map((field) => field.message).join(' ') : failure.message,
    fields: attached,
    conflict: failure.conflict,
  };
}

export function thrownFailure(failure: AdminFailure): Error {
  const shown = presentFailure(failure, []);
  return new Error(shown.message);
}

/** The keys a failure's fields are shown on, and whether any message has no field to sit on. */
export function placeFailure<K extends string>(
  failure: AdminFailure,
  fields: readonly K[],
): { errors: Partial<Record<K, string>>; summary: string | null } {
  const presented = presentFailure(failure, fields);
  const errors: Partial<Record<K, string>> = {};
  for (const field of presented.fields ?? []) {
    errors[field.field as K] = field.message;
  }
  const unplaced = (failure.fields ?? []).some((field) => !fields.includes(field.field as K));
  return {
    errors,
    summary: Object.keys(errors).length > 0 && !unplaced ? null : presented.message,
  };
}
