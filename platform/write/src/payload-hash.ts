import { createHash } from 'node:crypto';

/**
 * SHA-256 hex of the validated command as canonical JSON: keys sorted
 * recursively, array order kept, undefined keys skipped, no spaces.
 */
export function payloadHash(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

function canonicalJson(value: unknown, path = ''): string {
  if (value === null) {
    return 'null';
  }
  if (typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error(`Payload at ${path || 'root'} is not plain JSON (${String(value)}).`);
    }
    return JSON.stringify(value);
  }
  if (typeof value === 'bigint' || typeof value === 'function' || value instanceof Date) {
    throw new Error(`Payload at ${path || 'root'} is not plain JSON (${describe(value)}).`);
  }
  if (Array.isArray(value)) {
    const items = value.map((item, index) => canonicalJson(item, pathOf(path, String(index))));
    return `[${items.join(',')}]`;
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value as Record<string, unknown>)
      .filter((key) => (value as Record<string, unknown>)[key] !== undefined)
      .sort();
    const parts = keys.map((key) => {
      const nested = canonicalJson((value as Record<string, unknown>)[key], pathOf(path, key));
      return `${JSON.stringify(key)}:${nested}`;
    });
    return `{${parts.join(',')}}`;
  }
  throw new Error(`Payload at ${path || 'root'} is not plain JSON (${describe(value)}).`);
}

function pathOf(parent: string, key: string): string {
  return parent.length === 0 ? key : `${parent}.${key}`;
}

function describe(value: unknown): string {
  if (typeof value === 'bigint') {
    return 'bigint';
  }
  if (typeof value === 'function') {
    return 'function';
  }
  if (value instanceof Date) {
    return 'Date';
  }
  return typeof value;
}
