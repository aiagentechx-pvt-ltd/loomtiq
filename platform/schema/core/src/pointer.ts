import { isPlainObject, readOwn } from './json.js'

/** RFC 6901 JSON Pointer. An empty path is `""`. */
export function pathToPointer(path: readonly (string | number)[]): string {
  if (path.length === 0) return ''
  return `/${path.map((segment) => escapeSegment(String(segment))).join('/')}`
}

export function escapeSegment(segment: string): string {
  return segment.replace(/~/g, '~0').replace(/\//g, '~1')
}

export function pointerToPath(pointer: string): string[] {
  if (pointer === '') return []
  if (!pointer.startsWith('/')) {
    throw new Error('A JSON pointer must be empty or start with /')
  }
  return pointer
    .slice(1)
    .split('/')
    .map((segment) => segment.replace(/~1/g, '/').replace(/~0/g, '~'))
}

export function joinPointer(base: string, segment: string): string {
  return `${base}/${escapeSegment(segment)}`
}

export function parentPointer(pointer: string): string {
  const slash = pointer.lastIndexOf('/')
  // A pointer whose only slash is the leading one has an empty parent, same as slice(0, 0).
  if (slash < 1) return ''
  return pointer.slice(0, slash)
}

export interface PointerHit {
  found: boolean
  value: unknown
}

const INDEX = /^(0|[1-9][0-9]*)$/

/**
 * Own-property pointer read. Missing keys, prototype keys, and non-canonical
 * array indexes are not found.
 */
export function getByPointer(value: unknown, pointer: string): PointerHit {
  let current = value
  for (const segment of pointerToPath(pointer)) {
    if (Array.isArray(current)) {
      if (!INDEX.test(segment)) return { found: false, value: undefined }
      const index = Number(segment)
      if (index >= current.length) return { found: false, value: undefined }
      current = current[index]
      continue
    }
    if (!isPlainObject(current) || !Object.hasOwn(current, segment)) {
      return { found: false, value: undefined }
    }
    current = readOwn(current, segment)
  }
  return { found: true, value: current }
}
