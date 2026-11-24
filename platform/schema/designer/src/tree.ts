export function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function readOwn(value: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key)
  if (!descriptor || !Object.hasOwn(descriptor, 'value')) return undefined
  return descriptor.value
}

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

export function fieldNameOf(pointer: string): string | undefined {
  const parts = pointer.split('/').slice(1)
  if (parts.length !== 1 || parts[0] === undefined || parts[0] === '') return undefined
  return decodeURIComponent(parts[0].replace(/~1/g, '/').replace(/~0/g, '~'))
}
