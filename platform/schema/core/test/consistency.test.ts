import { describe, expect, it } from 'vitest'
import { checkConsistency } from '../src/index.js'
import { purchaseOrder } from './fixture.js'

function codes(level: 'error' | 'warning', doc: unknown, designer = false): string[] {
  const report = checkConsistency(doc, { designer })
  return (level === 'error' ? report.errors : report.warnings).map((item) => item.code)
}

describe('every consistency error and warning', () => {
  const po = purchaseOrder()

  it('errors when a section points at a missing field', () => {
    const uiSchema = structuredClone(po.uiSchema) as { 'ui:loomtiq': { sections: { fields: string[] }[] } }
    uiSchema['ui:loomtiq'].sections[0]?.fields.push('/deliveryDate')
    const report = checkConsistency({ dataSchema: po.dataSchema, uiSchema })
    expect(report.errors).toContainEqual(
      expect.objectContaining({ pointer: '/deliveryDate', code: 'UNKNOWN_FIELD' }),
    )
  })

  it('errors when a widget does not apply to the field type', () => {
    const uiSchema = structuredClone(po.uiSchema) as Record<string, unknown>
    uiSchema.supplier = { 'ui:widget': 'checkbox' }
    expect(codes('error', { dataSchema: po.dataSchema, uiSchema })).toContain('INCOMPATIBLE_WIDGET')
  })

  it('errors when a display does not apply to the field type', () => {
    const uiSchema = structuredClone(po.uiSchema) as Record<string, unknown>
    uiSchema.supplier = { 'ui:loomtiq': { display: 'currency' } }
    expect(codes('error', { dataSchema: po.dataSchema, uiSchema })).toContain('INCOMPATIBLE_DISPLAY')
  })

  it('errors on an unknown widget, display, or field name while designing, and warns while rendering', () => {
    const uiSchema = structuredClone(po.uiSchema) as Record<string, unknown>
    uiSchema.supplier = { 'ui:widget': 'supplierPicker', 'ui:field': 'SupplierCard', 'ui:loomtiq': { display: 'sparkline' } }
    const designing = checkConsistency({ dataSchema: po.dataSchema, uiSchema }, { designer: true })
    expect(designing.errors.map((item) => item.code)).toEqual(
      expect.arrayContaining(['UNKNOWN_WIDGET', 'UNKNOWN_UI_FIELD', 'UNKNOWN_DISPLAY']),
    )
    const rendering = checkConsistency({ dataSchema: po.dataSchema, uiSchema })
    expect(rendering.warnings.map((item) => item.code)).toEqual(
      expect.arrayContaining(['UNKNOWN_WIDGET', 'UNKNOWN_UI_FIELD', 'UNKNOWN_DISPLAY']),
    )
    expect(rendering.errors.map((item) => item.code)).not.toEqual(
      expect.arrayContaining(['UNKNOWN_WIDGET', 'UNKNOWN_DISPLAY']),
    )
  })

  it('errors when a field is placed twice', () => {
    const uiSchema = structuredClone(po.uiSchema) as { 'ui:loomtiq': { sections: { fields: string[] }[] } }
    uiSchema['ui:loomtiq'].sections[1]?.fields.push('/supplier')
    expect(codes('error', { dataSchema: po.dataSchema, uiSchema })).toContain('DUPLICATE_FIELD')
  })

  it('errors when lookup settings differ', () => {
    const dataSchema = structuredClone(po.dataSchema) as {
      properties: Record<string, unknown>
    }
    dataSchema.properties.supplier = {
      type: 'string',
      'x-loomtiq': { lookup: { source: 'dataset:a', valueColumn: 'code', allowFreeText: false } },
    }
    const uiSchema = structuredClone(po.uiSchema) as Record<string, unknown>
    uiSchema.supplier = {
      'ui:loomtiq': {
        widget: 'dataset-lookup',
        source: 'dataset:b',
        valueColumn: 'code',
        labelColumn: 'name',
        allowFreeText: false,
      },
    }
    expect(codes('error', { dataSchema, uiSchema })).toContain('LOOKUP_MISMATCH')
  })

  it('errors on an invalid extension or an unknown version', () => {
    const uiSchema = structuredClone(po.uiSchema) as { 'ui:loomtiq': Record<string, unknown> }
    uiSchema['ui:loomtiq'] = { version: 1, extra: true }
    expect(codes('error', { dataSchema: po.dataSchema, uiSchema })).toContain('INVALID_EXTENSION')
    uiSchema['ui:loomtiq'] = { version: 2 }
    expect(codes('error', { dataSchema: po.dataSchema, uiSchema })).toContain('UNSUPPORTED_VERSION')
  })

  it('warns when an optional field is not placed', () => {
    const uiSchema = structuredClone(po.uiSchema) as { 'ui:loomtiq': { sections: { fields: string[] }[] } }
    const header = uiSchema['ui:loomtiq'].sections[0]
    if (!header) throw new Error('missing header')
    header.fields = header.fields.filter((field) => field !== '/status')
    expect(codes('warning', { dataSchema: po.dataSchema, uiSchema })).toContain('UNPLACED_FIELD')
  })

  it('warns when a required field is not placed', () => {
    const uiSchema = structuredClone(po.uiSchema) as { 'ui:loomtiq': { sections: { fields: string[] }[] } }
    const header = uiSchema['ui:loomtiq'].sections[0]
    if (!header) throw new Error('missing header')
    header.fields = header.fields.filter((field) => field !== '/supplier')
    expect(codes('warning', { dataSchema: po.dataSchema, uiSchema })).toContain('UNPLACED_REQUIRED')
  })

  it('warns when a colour rule matches no enum value', () => {
    const uiSchema = structuredClone(po.uiSchema) as {
      status: { 'ui:loomtiq': { tagRules: { match: string }[] } }
    }
    uiSchema.status['ui:loomtiq'].tagRules.push({ match: 'closed', tone: 'amber' } as { match: string })
    expect(codes('warning', { dataSchema: po.dataSchema, uiSchema })).toContain('TAG_RULE_NO_MATCH')
  })

  it('warns when ui:order disagrees with the sections', () => {
    const uiSchema = structuredClone(po.uiSchema) as { 'ui:order': string[] }
    uiSchema['ui:order'] = ['supplier', 'poNumber']
    expect(codes('warning', { dataSchema: po.dataSchema, uiSchema })).toContain('ORDER_MISMATCH')
  })

  it('warns when ui:readonly or ui:disabled is not backed by the Data Schema', () => {
    const uiSchema = structuredClone(po.uiSchema) as Record<string, unknown>
    uiSchema.supplier = { 'ui:readonly': true }
    expect(codes('warning', { dataSchema: po.dataSchema, uiSchema })).toContain('READONLY_NOT_ENFORCED')
    uiSchema.supplier = { 'ui:disabled': true }
    expect(codes('warning', { dataSchema: po.dataSchema, uiSchema })).toContain('READONLY_NOT_ENFORCED')
  })

  it('warns when an object omits additionalProperties: false', () => {
    const dataSchema = structuredClone(po.dataSchema) as { additionalProperties?: boolean }
    delete dataSchema.additionalProperties
    expect(codes('warning', { dataSchema, uiSchema: po.uiSchema })).toContain('IMPLICIT_ADDITIONAL_PROPERTIES')
  })

  it('allows date display only on date and date-time fields', () => {
    const gridLayout = {
      schemaVersion: 1,
      kind: 'grid',
      id: 'dates',
      columns: [
        { id: 'c_date', pointer: '/orderDate', display: 'date' },
        { id: 'c_bad', pointer: '/supplier', display: 'date' },
      ],
    }
    const report = checkConsistency({ dataSchema: po.dataSchema, gridLayout })
    expect(report.errors.map((item) => item.pointer)).toContain('/supplier')
    expect(report.errors.map((item) => item.pointer)).not.toContain('/orderDate')
  })

  it('warns on an unknown ui:* key and keeps going', () => {
    const uiSchema = structuredClone(po.uiSchema) as Record<string, unknown>
    uiSchema['ui:madeUp'] = true
    expect(codes('warning', { dataSchema: po.dataSchema, uiSchema })).toContain('UNKNOWN_UI_KEY')
  })
})
