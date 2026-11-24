import { isPlainObject, ownKeys, readOwn } from './json.js'
import { getByPointer, joinPointer } from './pointer.js'
import { errorOf, type SchemaError } from './problem.js'
import type { LookupFilter, LookupKey, ValidateLookupsInput } from './types.js'

interface Site {
  pointer: string
  source: string
  valueColumn: string
  key: LookupKey
  filter?: LookupFilter
}

export async function validateLookups(input: ValidateLookupsInput): Promise<SchemaError[]> {
  const errors: SchemaError[] = []
  const sites: Site[] = []
  collect(input.dataSchema, '', input.record, errors, sites)
  const groups = new Map<string, { source: string; valueColumn: string; filters: LookupFilter[]; sites: Site[] }>()
  for (const site of sites) {
    const id = JSON.stringify([site.source, site.valueColumn, site.filter ?? null])
    const group = groups.get(id)
    if (group) group.sites.push(site)
    else {
      groups.set(id, {
        source: site.source,
        valueColumn: site.valueColumn,
        filters: site.filter ? [site.filter] : [],
        sites: [site],
      })
    }
  }
  const settled = await Promise.all(
    [...groups.values()].map(async (group) => ({
      group,
      result: await input.resolver.existing(
        group.source,
        group.valueColumn,
        group.sites.map((site) => site.key),
        group.filters,
      ),
    })),
  )
  for (const { group, result } of settled) {
    if (result.denied) {
      const label = result.label ?? input.sourceLabels?.[group.source] ?? group.source
      for (const site of group.sites) {
        errors.push(errorOf(site.pointer, 'lookupAccess', `You don't have access to ${label}`, { source: group.source }))
      }
      continue
    }
    for (const site of group.sites) {
      if (result.found.has(String(site.key))) continue
      if (group.filters.length > 0) {
        errors.push(errorOf(site.pointer, 'lookupFilter', 'Not a valid choice for the current filter', {}))
      } else {
        errors.push(errorOf(site.pointer, 'lookup', 'Not a valid choice', {}))
      }
    }
  }
  return errors
}

function collect(schema: unknown, pointer: string, root: unknown, errors: SchemaError[], sites: Site[]): void {
  if (!isPlainObject(schema)) return
  const lookup = isPlainObject(schema['x-loomtiq']) ? schema['x-loomtiq'].lookup : undefined
  if (isPlainObject(lookup) && typeof lookup.source === 'string' && typeof lookup.valueColumn === 'string') {
    const hit = pointer === '' ? { found: true, value: root } : getByPointer(root, pointer)
    const value = hit.found ? hit.value : undefined
    if (value !== undefined && value !== null && value !== '' && (typeof value === 'string' || typeof value === 'number')) {
      const filter = isPlainObject(lookup.filter) ? lookup.filter : undefined
      if (filter && typeof filter.fromPointer === 'string' && typeof filter.column === 'string') {
        const dependency = getByPointer(root, filter.fromPointer)
        const empty = !dependency.found || dependency.value === undefined || dependency.value === null || dependency.value === ''
        if (empty) {
          errors.push(errorOf(pointer, 'lookupFilter', 'Choose the related field first', {}))
        } else if (lookup.allowFreeText !== true) {
          const dependencyValue = dependency.value
          if (typeof dependencyValue !== 'string' && typeof dependencyValue !== 'number' && typeof dependencyValue !== 'boolean') {
            errors.push(errorOf(pointer, 'lookupFilter', 'Not a valid choice for the current filter', {}))
          } else {
            sites.push({
              pointer,
              source: lookup.source,
              valueColumn: lookup.valueColumn,
              key: value,
              filter: { column: filter.column, op: 'eq', value: dependencyValue },
            })
          }
        }
      } else if (lookup.allowFreeText !== true) {
        sites.push({ pointer, source: lookup.source, valueColumn: lookup.valueColumn, key: value })
      }
    }
  }
  if (isPlainObject(schema.properties)) {
    for (const name of ownKeys(schema.properties)) {
      collect(readOwn(schema.properties, name), joinPointer(pointer, name), root, errors, sites)
    }
  }
  if (isPlainObject(schema.items)) {
    const value = pointer === '' ? root : getByPointer(root, pointer).value
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index++) {
        collect(schema.items, `${pointer}/${index}`, root, errors, sites)
      }
    }
  }
}
