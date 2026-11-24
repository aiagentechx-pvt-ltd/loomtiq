import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures')

export function loadJson(name: string): unknown {
  return JSON.parse(readFileSync(join(root, name), 'utf8')) as unknown
}

export function purchaseOrder(): { dataSchema: unknown; uiSchema: unknown; submit: unknown } {
  return {
    dataSchema: loadJson('po.data-schema.json'),
    uiSchema: loadJson('po.ui-schema.json'),
    submit: loadJson('po.submit.json'),
  }
}

export function stripExtensions(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => stripExtensions(item))
  if (value && typeof value === 'object') {
    const copy: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value)) {
      if (key === 'x-loomtiq' || key === 'ui:loomtiq') continue
      copy[key] = stripExtensions(child)
    }
    return copy
  }
  return value
}
