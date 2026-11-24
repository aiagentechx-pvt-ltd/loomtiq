import invoiceSchema from '../../fixtures/invoice.data-schema.json' with { type: 'json' }
import invoiceUi from '../../fixtures/invoice.ui-schema.json' with { type: 'json' }
import lookupSchema from '../../fixtures/lookup.data-schema.json' with { type: 'json' }
import lookupUi from '../../fixtures/lookup.ui-schema.json' with { type: 'json' }
import document from '../../fixtures/parity.json' with { type: 'json' }
import settingsSchema from '../../fixtures/settings.data-schema.json' with { type: 'json' }
import settingsUi from '../../fixtures/settings.ui-schema.json' with { type: 'json' }
import poSchema from '../../fixtures/po.data-schema.json' with { type: 'json' }
import poUi from '../../fixtures/po.ui-schema.json' with { type: 'json' }

export interface ParityError {
  pointer: string
  keyword: string
  message: string
  params: Record<string, unknown>
}

export interface ParityRecord {
  mode: 'edit' | 'submit'
  record: unknown
  before?: unknown
  rjsfValid: boolean
  errors: ParityError[]
}

export interface ParitySet {
  name: string
  dataSchema: unknown
  uiSchema: unknown
  records: ParityRecord[]
}

interface RawSet {
  name: string
  fixture?: string
  dataSchema?: unknown
  uiSchema?: unknown
  records: ParityRecord[]
}

const fixtures: Record<string, { dataSchema: unknown; uiSchema: unknown }> = {
  po: { dataSchema: poSchema, uiSchema: poUi },
  invoice: { dataSchema: invoiceSchema, uiSchema: invoiceUi },
  settings: { dataSchema: settingsSchema, uiSchema: settingsUi },
  lookup: { dataSchema: lookupSchema, uiSchema: lookupUi },
}

/** Shared cases. A named fixture is the real schema file; anything else is inline. */
export function paritySets(): ParitySet[] {
  const sets = (document as { sets: RawSet[] }).sets
  return sets.map((set) => {
    if (set.fixture !== undefined) {
      const fixture = fixtures[set.fixture]
      if (!fixture) throw new Error(`Unknown parity fixture "${set.fixture}"`)
      return { name: set.name, dataSchema: fixture.dataSchema, uiSchema: fixture.uiSchema, records: set.records }
    }
    if (set.dataSchema === undefined || set.uiSchema === undefined) throw new Error(`Parity set "${set.name}" has no schema`)
    return { name: set.name, dataSchema: set.dataSchema, uiSchema: set.uiSchema, records: set.records }
  })
}
