import { getByPointer, pointerToPath } from '@loomtiq/schema-core'
import { isRecord, readOwn } from './plain.js'

export interface VisibleAtom {
  pointer: string
  op: 'eq' | 'ne' | 'in' | 'filled' | 'empty'
  value?: unknown
}

export type VisibleWhen = VisibleAtom | { all: VisibleAtom[] } | { any: VisibleAtom[] }

function same(left: unknown, right: unknown): boolean {
  return Object.is(left, right) || (left === 0 && right === 0)
}

function filled(value: unknown): boolean {
  if (value === undefined || value === null || value === '') return false
  if (Array.isArray(value)) return value.length > 0
  return true
}

export function matchesAtom(atom: VisibleAtom, record: unknown): boolean {
  const hit = getByPointer(record, atom.pointer)
  const value = hit.found ? hit.value : undefined
  if (atom.op === 'empty') return !filled(value)
  if (atom.op === 'filled') return filled(value)
  if (atom.op === 'eq') return same(value, atom.value)
  if (atom.op === 'ne') return !same(value, atom.value)
  if (atom.op === 'in') return Array.isArray(atom.value) && atom.value.some((item) => same(item, value))
  return false
}

export function isVisible(rule: VisibleWhen | undefined, record: unknown, invalid: boolean): boolean {
  if (invalid) return true
  if (!rule) return true
  if ('all' in rule) return rule.all.every((atom) => matchesAtom(atom, record))
  if ('any' in rule) return rule.any.some((atom) => matchesAtom(atom, record))
  return matchesAtom(rule, record)
}

/** DOM id for a pointer. No `.` or `[`, which react-hook-form would treat as nesting. */
export function controlToken(pointer: string): string {
  let out = ''
  for (const char of pointer) {
    const code = char.charCodeAt(0)
    const plain = (code >= 48 && code <= 57) || (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
    out += plain ? char : `_${code.toString(16)}_`
  }
  return out
}

export function readPath(record: unknown, pointer: string): unknown {
  const hit = getByPointer(record, pointer)
  return hit.found ? hit.value : undefined
}

export function writePath(record: unknown, pointer: string, value: unknown): void {
  const parts = pointerToPath(pointer).filter((part) => part !== '*')
  if (parts.length === 0 || !isRecord(record)) return
  let current: unknown = record
  for (let index = 0; index < parts.length - 1; index += 1) {
    const part = parts[index]
    if (part === undefined) return
    if (Array.isArray(current)) {
      current = current[Number(part)]
      continue
    }
    if (!isRecord(current)) return
    current = readOwn(current, part)
  }
  const last = parts.at(-1)
  if (last === undefined) return
  if (Array.isArray(current)) {
    current[Number(last)] = value
    return
  }
  if (!isRecord(current)) return
  if (value === undefined) {
    Reflect.deleteProperty(current, last)
    return
  }
  Object.defineProperty(current, last, { value, enumerable: true, writable: true, configurable: true })
}

export function concretePointer(pointer: string, index: number): string {
  return pointer.replace('*', String(index))
}

export function deletePath(record: unknown, pointer: string): void {
  writePath(record, pointer, undefined)
}
