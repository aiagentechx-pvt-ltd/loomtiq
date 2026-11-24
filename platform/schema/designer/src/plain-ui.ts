import { isRecord, readOwn } from './tree.js'

/** Drops `ui:loomtiq` so the form renders one column in `ui:order` still with the schema packages. */
export function plainUiSchema(uiSchema: Record<string, unknown>): Record<string, unknown> {
  return strip(uiSchema) as Record<string, unknown>
}

function strip(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => strip(item))
  if (!isRecord(value)) return value
  const out: Record<string, unknown> = {}
  for (const key of Object.keys(value)) {
    if (key === 'ui:loomtiq') continue
    out[key] = strip(readOwn(value, key))
  }
  return out
}
