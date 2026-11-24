import { canonicalJson } from '@loomtiq/schema-core'

const identity = new WeakMap<object, number>()
let serial = 1

function stamp(value: unknown): string {
  try {
    return canonicalJson(value)
  } catch {
    if (value !== null && typeof value === 'object') {
      let id = identity.get(value)
      if (id === undefined) {
        serial += 1
        id = serial
        identity.set(value, id)
      }
      return `invalid:${id}`
    }
    return `invalid:${String(value)}`
  }
}

export interface LayoutKeyInput {
  dataSchema: unknown
  uiSchema: unknown
  mode: string
  widgetNames: string
  displayNames: string
}

/** Every part that changes the form model is in the key. Blanking one part shares the wrong model. */
export function layoutKey(input: LayoutKeyInput): string {
  return [stamp(input.dataSchema), stamp(input.uiSchema), input.mode, input.widgetNames, input.displayNames].join('\u0000')
}

export function namesKey(names: readonly string[]): string {
  return [...names].sort().join('\n')
}
