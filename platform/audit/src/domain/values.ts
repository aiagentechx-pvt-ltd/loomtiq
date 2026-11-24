import { MAX_AUDIT_VALUE_BYTES, MAX_NAME_LENGTH } from './constants';
import { AuditInputError } from './errors';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const MODULE_NAME = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
const ENTITY_NAME = /^[a-z][a-z0-9_]*$/;

/** JSON value stored in `before_value` or `after_value`. `null` is JSON null. */
export type AuditValue =
  null | string | number | boolean | AuditValue[] | { readonly [key: string]: AuditValue };

export interface AuditField {
  readonly field: string;
  /** Omitted means this side does not exist (SQL NULL). `null` is a JSON null. */
  readonly before?: AuditValue;
  readonly after?: AuditValue;
}

export function isUuid(value: string): boolean {
  return UUID.test(value);
}

export function assertUuid(value: string, label: string): void {
  if (!isUuid(value)) {
    throw new AuditInputError(`${label} must be a UUID.`);
  }
}

export function assertModuleName(value: string): void {
  if (!MODULE_NAME.test(value) || value.length > MAX_NAME_LENGTH) {
    throw new AuditInputError('module must be a kebab-case name of at most 200 characters.');
  }
}

export function assertEntityName(value: string, label: string): void {
  if (!ENTITY_NAME.test(value) || value.length > MAX_NAME_LENGTH) {
    throw new AuditInputError(`${label} must be a lowercase name of at most 200 characters.`);
  }
}

export function assertActorLabel(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_NAME_LENGTH) {
    throw new AuditInputError('actor label must be 1 to 200 characters.');
  }
  return trimmed;
}

export function assertAuditValue(value: unknown, label: string): void {
  walk(value, label, true);
  if (value !== undefined) {
    const bytes = Buffer.byteLength(JSON.stringify(value), 'utf8');
    if (bytes > MAX_AUDIT_VALUE_BYTES) {
      throw new AuditInputError(`${label} is larger than ${MAX_AUDIT_VALUE_BYTES} bytes.`);
    }
  }
}

/** SQL NULL and JSON null are different. Both sides omitted carries no change. */
export function sameAuditValue(
  left: AuditValue | undefined,
  right: AuditValue | undefined,
): boolean {
  if (left === undefined || right === undefined) {
    return left === right;
  }
  return stable(left) === stable(right);
}

function walk(value: unknown, label: string, top: boolean): void {
  if (value === undefined) {
    if (top) {
      return;
    }
    throw new AuditInputError(`${label} must not contain an empty value.`);
  }
  if (value === null || typeof value === 'string' || typeof value === 'boolean') {
    return;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new AuditInputError(`${label} must be a finite number.`);
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      if (!Object.hasOwn(value, index)) {
        throw new AuditInputError(`${label} must not contain an empty value.`);
      }
      walk(value[index], `${label}[${index}]`, false);
    }
    return;
  }
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      throw new AuditInputError(`${label} must be plain JSON.`);
    }
    for (const key of Object.keys(value)) {
      walk((value as Record<string, unknown>)[key], `${label}.${key}`, false);
    }
    return;
  }
  throw new AuditInputError(`${label} must be plain JSON.`);
}

function stable(value: AuditValue): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stable(item)).join(',')}]`;
  }
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${stable(value[key] as AuditValue)}`).join(',')}}`;
}
