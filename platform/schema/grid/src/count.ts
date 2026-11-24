import { getByPointer } from '@loomtiq/schema-core'

const UNSAFE = new Set(['__proto__', 'constructor', 'prototype'])

/**
 * Item count for a column pointer.
 * Missing or empty is 0. A non-array value is null (rendered as an en dash).
 * `*` segments sum the arrays they fan out to.
 */
export function countAt(row: unknown, pointer: string): number | null {
  if (!pointer.startsWith('/')) return null
  const segments = pointer.split('/').slice(1)
  if (!segments.includes('*')) {
    const hit = getByPointer(row, pointer)
    if (!hit.found || hit.value == null) return 0
    return Array.isArray(hit.value) ? hit.value.length : null
  }
  return walk(row, segments)
}

const pluralRules = new Intl.PluralRules('en')

export function countLabel(count: number, label: string): string {
  const word = label.trim().toLowerCase() || 'items'
  const unit = pluralRules.select(count) === 'one' ? singular(word) : word
  return `${count} ${unit}`
}

/** English singular for a column label. Regular plurals only; "taxes" becomes "tax", not "taxe". */
function singular(word: string): string {
  if (word.length > 4 && word.endsWith('ies') && !'aeiou'.includes(word.charAt(word.length - 4))) {
    return `${word.slice(0, -3)}y`
  }
  if (word.length > 3 && /(?:s|x|z|ch|sh)es$/.test(word)) return word.slice(0, -2)
  if (word.length > 2 && word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us') && !word.endsWith('is')) {
    return word.slice(0, -1)
  }
  return word
}

function walk(value: unknown, segments: string[]): number | null {
  const [head, ...rest] = segments
  if (head === undefined) {
    if (value == null) return 0
    return Array.isArray(value) ? value.length : null
  }
  if (head === '*') {
    if (value == null) return 0
    if (!Array.isArray(value)) return null
    let total = 0
    let sawCount = false
    let sawBad = false
    for (const item of value) {
      const child = walk(item, rest)
      if (child === null) {
        sawBad = true
        continue
      }
      sawCount = true
      total += child
    }
    if (!sawCount && sawBad) return null
    return total
  }
  if (value == null) return 0
  if (!isRecord(value)) return null
  if (UNSAFE.has(head)) return 0
  const descriptor = Object.getOwnPropertyDescriptor(value, head)
  if (!descriptor || !Object.hasOwn(descriptor, 'value')) return 0
  return walk(descriptor.value, rest)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
