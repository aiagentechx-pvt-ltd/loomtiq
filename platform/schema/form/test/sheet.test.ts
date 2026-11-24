import { describe, expect, it } from 'vitest'
import { validateSubmission } from '@loomtiq/schema-core'
import { previewSheet, type SheetColumn } from '../src/sheet.js'

const sku: SheetColumn = { name: 'sku', label: 'SKU', schema: { type: 'string', title: 'SKU' }, readOnly: false }
const qty: SheetColumn = { name: 'qty', label: 'Qty', schema: { type: 'number', title: 'Qty' }, readOnly: false }
const note: SheetColumn = { name: 'note', label: 'Note', schema: { type: 'string', title: 'Note' }, readOnly: false }

function itemSchema(properties: Record<string, unknown>, required: string[] = []): Record<string, unknown> {
  return { type: 'object', additionalProperties: false, properties, ...(required.length > 0 ? { required } : {}) }
}

describe('sheet paste', () => {
  it('pasting 500 spreadsheet rows lists the rejected row and keeps formula text', async () => {
    const lines = ['sku\tqty']
    for (let index = 1; index <= 500; index += 1) {
      lines.push(index === 500 ? `R${index}\t=SUM(A1)` : `R${index}\t${index}`)
    }
    const rejected = await previewSheet({
      text: lines.join('\n'),
      delimiter: '\t',
      columns: [sku, qty],
      itemSchema: itemSchema({ sku: sku.schema, qty: qty.schema }, ['sku', 'qty']),
      existingCount: 0,
    })
    expect(rejected.ok).toBe(false)
    expect(rejected.rows).toEqual([])
    const listed = rejected.errors.find((error) => error.value === '=SUM(A1)')
    expect(listed?.row).toBe(500)
    expect(listed?.message).toContain('=SUM(A1)')

    const markup = '<img src=x onerror=alert(1)>'
    const accepted = await previewSheet({
      text: `sku,note\n"A,B","=SUM(A1)"\n${markup},kept`,
      delimiter: ',',
      columns: [sku, note],
      itemSchema: itemSchema({ sku: sku.schema, note: note.schema }),
      existingCount: 0,
    })
    expect(accepted.ok).toBe(true)
    expect(accepted.rows[0]).toMatchObject({ sku: 'A,B', note: '=SUM(A1)' })
    expect(accepted.rows[1]).toMatchObject({ sku: markup, note: 'kept' })
  })
})

describe('S-1 sheet import', () => {
  it('unknown column applies nothing and keeps the value', async () => {
    const result = await previewSheet({
      text: 'sku,hostNote\nA,keep-me',
      delimiter: ',',
      columns: [sku],
      itemSchema: itemSchema({ sku: sku.schema }),
      existingCount: 0,
    })
    expect(result.ok).toBe(false)
    expect(result.rows).toEqual([])
    expect(result.errors.some((error) => error.field === 'hostNote' && error.value === 'keep-me')).toBe(true)
  })
})

describe('S-2 sheet import', () => {
  it('a tampered read-only cell applies nothing and the server rejects it', async () => {
    const locked = { type: 'string', title: 'Note', readOnly: true, default: 'keep' }
    const columns: SheetColumn[] = [sku, { name: 'note', label: 'Note', schema: locked, readOnly: true }]
    const schema = itemSchema({ sku: sku.schema, note: locked })
    const result = await previewSheet({
      text: 'sku\tnote\nA\ttampered',
      delimiter: '\t',
      columns,
      itemSchema: schema,
      existingCount: 0,
    })
    expect(result.ok).toBe(false)
    expect(result.rows).toEqual([])
    expect(result.errors.some((error) => error.keyword === 'readOnly' && error.value === 'tampered')).toBe(true)
    const server = await validateSubmission({
      dataSchema: {
        $schema: 'http://json-schema.org/draft-07/schema#',
        type: 'object',
        additionalProperties: false,
        properties: { rows: { type: 'array', items: schema } },
      },
      uiSchema: {},
      record: { rows: [{ sku: 'A', note: 'tampered' }] },
    })
    expect(server.some((error) => error.keyword === 'readOnly' && error.pointer === '/rows/0/note')).toBe(true)
  })
})

describe('S-5 sheet import', () => {
  it('passes the host regExp through', async () => {
    let seen = ''
    const result = await previewSheet({
      text: 'sku\nSKU-1',
      delimiter: '\t',
      columns: [{ ...sku, schema: { type: 'string', pattern: '^SKU-' } }],
      itemSchema: itemSchema({ sku: { type: 'string', pattern: '^SKU-' } }),
      existingCount: 0,
      regExp: (pattern) => {
        seen = pattern
        return /(?!)/
      },
    })
    expect(seen).toBe('^SKU-')
    expect(result.ok).toBe(false)
    expect(result.rows).toEqual([])
  })
})

describe('S-6 sheet import', () => {
  it('names an unsafe header and applies nothing', async () => {
    const result = await previewSheet({
      text: 'sku,__proto__\nA,pwned',
      delimiter: ',',
      columns: [sku],
      itemSchema: itemSchema({ sku: sku.schema }),
      existingCount: 0,
    })
    expect(result.ok).toBe(false)
    expect(result.rows).toEqual([])
    expect(result.errors.some((error) => error.keyword === 'unsafeKey' && error.field === '__proto__')).toBe(true)
  })
})

describe('sheet edges', () => {
  it('rejects a sheet that is empty, too long, duplicated, or positional with an extra cell', async () => {
    const columns = [sku, qty]
    const schema = itemSchema({ sku: sku.schema, qty: qty.schema })
    const empty = await previewSheet({ text: '', delimiter: '\t', columns, itemSchema: schema, existingCount: 0 })
    expect(empty).toEqual({ ok: true, rows: [], errors: [] })

    const tooMany = await previewSheet({
      text: Array.from({ length: 3 }, (_, index) => `A${index}\t1`).join('\n'),
      delimiter: '\t',
      columns,
      itemSchema: schema,
      existingCount: 2,
      maxItems: 3,
    })
    expect(tooMany.rows).toEqual([])
    expect(tooMany.errors[0]?.message).toBe('Too many rows')

    const extra = await previewSheet({
      text: 'GL-1\t1\textra',
      delimiter: '\t',
      columns,
      itemSchema: schema,
      existingCount: 0,
    })
    expect(extra.ok).toBe(false)
    expect(extra.errors[0]).toMatchObject({ value: 'extra', message: 'Column 3 is not a field' })

    const duplicated = await previewSheet({
      text: 'sku,SKU\nA,B',
      delimiter: ',',
      columns: [sku],
      itemSchema: itemSchema({ sku: sku.schema }),
      existingCount: 0,
    })
    expect(duplicated.rows).toEqual([])
    expect(duplicated.errors[0]?.message).toContain('listed twice')

    const numbers = await previewSheet({
      text: 'GL-1\t-3',
      delimiter: '\t',
      columns,
      itemSchema: schema,
      existingCount: 0,
    })
    expect(numbers.rows[0]).toMatchObject({ sku: 'GL-1', qty: -3 })

    const flags = await previewSheet({
      text: 'true\nfalse',
      delimiter: '\t',
      columns: [{ name: 'on', label: 'On', schema: { type: 'boolean' }, readOnly: false }],
      itemSchema: itemSchema({ on: { type: 'boolean' } }),
      existingCount: 0,
    })
    expect(flags.rows.map((row) => row.on)).toEqual([true, false])

    const quoted = await previewSheet({
      text: '"say ""hi""",1',
      delimiter: ',',
      columns,
      itemSchema: schema,
      existingCount: 0,
    })
    expect(quoted.rows[0]).toMatchObject({ sku: 'say "hi"', qty: 1 })

    const locked = { type: 'string', readOnly: true, default: 'keep' }
    const blank = await previewSheet({
      text: 'A\t',
      delimiter: '\t',
      columns: [sku, { name: 'note', label: 'Note', schema: locked, readOnly: true }],
      itemSchema: itemSchema({ sku: sku.schema, note: locked }),
      existingCount: 0,
    })
    expect(blank.rows[0]).toMatchObject({ sku: 'A', note: 'keep' })

    const broken = await previewSheet({
      text: 'A',
      delimiter: '\t',
      columns: [sku],
      itemSchema: { type: 'object', properties: { sku: { type: 'string', pattern: 'a'.repeat(400) } } },
      existingCount: 0,
    })
    expect(broken.ok).toBe(false)
    expect(broken.rows).toEqual([])
    expect(broken.errors[0]?.keyword).toBe('schema')
  })
})

describe('S-7 sheet import', () => {
  it('decides sheet size before the walk', async () => {
    const result = await previewSheet({
      text: `sku,__proto__\n${'x'.repeat(40)},pwned`,
      delimiter: ',',
      columns: [sku],
      itemSchema: itemSchema({ sku: sku.schema }),
      existingCount: 0,
      maxBytes: 16,
    })
    expect(result.errors.map((error) => error.message)).toEqual(['Sheet is too large'])
    expect(result.rows).toEqual([])
  })
})
