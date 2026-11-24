import { zodJitlessReady } from './zod-jitless.js'
import { z } from 'zod'
import { LIMITS } from './limits.js'

if (!zodJitlessReady) throw new Error('Zod jitless flag was not set')

/** Keeps the flag on after zod has copied the global. */
export const zodConfig = z.config({ jitless: true })

const tone = z.enum(['indigo', 'green', 'red', 'amber', 'blue', 'purple', 'teal', 'rose', 'neutral'])
const tagFallback = z.union([tone, z.literal('auto')])

const tagRuleSchema = z
  .object({
    match: z.union([z.string(), z.number(), z.boolean()]),
    tone,
    label: z.string().min(1).max(LIMITS.maxLabelLength).optional(),
  })
  .strict()

const lookupFilterSchema = z
  .object({
    column: z.string().min(1),
    fromPointer: z.string().startsWith('/'),
  })
  .strict()

const lookupSchema = z
  .object({
    source: z.string().min(1).max(LIMITS.maxSourceIdLength),
    valueColumn: z.string().min(1),
    filter: lookupFilterSchema.optional(),
    allowFreeText: z.boolean().optional(),
  })
  .strict()

const xLoomtiqFields = {
  type: z.enum(['money', 'decimal']).optional(),
  scale: z.number().int().min(0).max(LIMITS.maxDecimalScale).optional(),
  signed: z.boolean().optional(),
  currency: z.string().regex(/^[A-Z]{3}$/).optional(),
  currencyPointer: z.string().startsWith('/').optional(),
  fixedRows: z.boolean().optional(),
  messages: z.record(z.string(), z.string().max(LIMITS.maxMessageLength)).optional(),
  lookup: lookupSchema.optional(),
}

/** Nested `x-loomtiq`. `version` is rejected here; it belongs only on the root. */
export const xLoomtiqSchema = z.object(xLoomtiqFields).strict()

export const xLoomtiqRootSchema = z
  .object({
    version: z.literal(1),
    ...xLoomtiqFields,
  })
  .strict()

const visibleAtom = z
  .object({
    pointer: z.string().startsWith('/'),
    op: z.enum(['eq', 'ne', 'in', 'filled', 'empty']),
    value: z.unknown().optional(),
  })
  .strict()

export const visibleWhenSchema = z.union([
  visibleAtom,
  z.object({ all: z.array(visibleAtom).min(1) }).strict(),
  z.object({ any: z.array(visibleAtom).min(1) }).strict(),
])

const lineColumnSchema = z
  .object({
    field: z.string().min(1),
    width: z.number().int().min(60).max(480).optional(),
    display: z.string().min(1).max(40).optional(),
    label: z.string().min(1).max(LIMITS.maxLabelLength).optional(),
  })
  .strict()

const computedSchema = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1).max(LIMITS.maxLabelLength).optional(),
    op: z.literal('multiply'),
    of: z.array(z.string().min(1)).min(2),
    display: z.string().min(1).max(40).optional(),
  })
  .strict()

const totalSchema = z
  .object({
    column: z.string().min(1),
    op: z.enum(['sum', 'count', 'min', 'max']),
    label: z.string().min(1).max(LIMITS.maxLabelLength).optional(),
  })
  .strict()

const lineGridSchema = z
  .object({
    columns: z.array(lineColumnSchema).min(1),
    computed: z.array(computedSchema).optional(),
    totals: z.array(totalSchema).optional(),
  })
  .strict()

/** Optional line identity. Absent keys leave the line grid unchanged. */
const lineIdentitySchema = z
  .object({
    rowKey: z.string().startsWith('/').optional(),
    rowVersion: z.string().startsWith('/').optional(),
  })
  .strict()

export const uiLoomtiqFieldSchema = z
  .object({
    widget: z.string().min(1).max(80).optional(),
    display: z.string().min(1).max(40).optional(),
    span: z.union([z.literal(1), z.literal(2), z.literal(3)]).optional(),
    visibleWhen: visibleWhenSchema.optional(),
    tagRules: z.array(tagRuleSchema).max(LIMITS.maxTagRules).optional(),
    tagFallback: tagFallback.optional(),
    currency: z.string().regex(/^[A-Z]{3}$/).optional(),
    dateStyle: z.enum(['medium', 'iso', 'dmy']).optional(),
    thresholds: z
      .object({ low: z.number(), mid: z.number() })
      .strict()
      .refine((value) => value.low < value.mid, { message: 'thresholds.low must be less than thresholds.mid' })
      .optional(),
    decimals: z.number().int().nonnegative().optional(),
    source: z.string().min(1).max(LIMITS.maxSourceIdLength).optional(),
    valueColumn: z.string().min(1).optional(),
    labelColumn: z.string().min(1).optional(),
    extraColumns: z.array(z.string().min(1)).max(LIMITS.maxExtraColumns).optional(),
    pageSize: z.union([z.literal(10), z.literal(25), z.literal(50)]).optional(),
    filter: lookupFilterSchema.optional(),
    allowFreeText: z.boolean().optional(),
    grid: lineGridSchema.optional(),
    lines: lineIdentitySchema.optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.widget !== 'dataset-lookup') return
    for (const key of ['source', 'valueColumn', 'labelColumn'] as const) {
      if (!value[key]) {
        context.addIssue({ code: 'custom', message: `${key} is required for dataset-lookup`, path: [key] })
      }
    }
  })

const noteSchema = z
  .object({
    after: z.string().startsWith('/'),
    text: z.string(),
  })
  .strict()

const sectionSchema = z
  .object({
    id: z.string().min(1),
    title: z.string().min(1).max(LIMITS.maxLabelLength),
    description: z.string().optional(),
    columns: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    collapsible: z.boolean().optional(),
    fields: z.array(z.string().startsWith('/')),
    notes: z.array(noteSchema).optional(),
  })
  .strict()

export const uiLoomtiqRootSchema = z
  .object({
    version: z.literal(1),
    id: z.string().min(1).max(120).optional(),
    sections: z.array(sectionSchema).optional(),
    steps: z.boolean().optional(),
    purpose: z.enum(['edit', 'submit']).optional(),
  })
  .strict()

const gridColumnSchema = z
  .object({
    id: z.string().min(1).max(80),
    pointer: z.string().min(1).refine((value) => value.startsWith('/') || value.startsWith('$'), {
      message: 'Column pointer must be a JSON pointer or a virtual column',
    }),
    label: z.string().min(1).max(LIMITS.maxLabelLength).optional(),
    width: z.number().int().min(60).max(480).optional(),
    pin: z.union([z.null(), z.literal('left')]).optional(),
    hidden: z.boolean().optional(),
    align: z.enum(['start', 'end']).optional(),
    sortable: z.boolean().optional(),
    filterable: z.boolean().optional(),
    display: z.string().min(1).max(40).optional(),
    tagRules: z.array(tagRuleSchema).max(LIMITS.maxTagRules).optional(),
    tagFallback: tagFallback.optional(),
    currency: z.string().regex(/^[A-Z]{3}$/).optional(),
    dateStyle: z.enum(['medium', 'iso', 'dmy']).optional(),
    thresholds: z
      .object({ low: z.number(), mid: z.number() })
      .strict()
      .refine((value) => value.low < value.mid, { message: 'thresholds.low must be less than thresholds.mid' })
      .optional(),
    decimals: z.number().int().nonnegative().optional(),
    /** Optional. With the Data Schema lookup, this is the column `getByKey` shows. Absent means the cell is not configured. */
    labelColumn: z.string().min(1).optional(),
  })
  .strict()

export const gridLayoutSchema = z
  .object({
    schemaVersion: z.literal(1),
    kind: z.literal('grid'),
    id: z.string().min(1),
    rowKey: z.string().startsWith('/').optional(),
    columns: z.array(gridColumnSchema),
    defaultSort: z
      .array(
        z
          .object({
            pointer: z.string().min(1),
            dir: z.enum(['asc', 'desc']),
          })
          .strict(),
      )
      .max(3)
      .optional(),
    pageSize: z.number().int().min(1).max(200).optional(),
    card: z
      .object({
        title: z.string().min(1),
        subtitle: z.string().min(1).optional(),
        fields: z.array(z.string().min(1)).max(6),
      })
      .strict()
      .optional(),
  })
  .strict()

export type XLoomtiq = z.infer<typeof xLoomtiqSchema>
export type XLoomtiqRoot = z.infer<typeof xLoomtiqRootSchema>
export type UiLoomtiqField = z.infer<typeof uiLoomtiqFieldSchema>
export type UiLoomtiqRoot = z.infer<typeof uiLoomtiqRootSchema>
export type GridLayout = z.infer<typeof gridLayoutSchema>

export interface ExtensionFailure {
  ok: false
  code: 'INVALID_EXTENSION' | 'UNSUPPORTED_VERSION'
  message: string
}

export function parseExtension<T>(
  schema: z.ZodType<T>,
  value: unknown,
  label: string,
  versionAt: 'required' | 'forbidden',
): { ok: true; value: T } | ExtensionFailure {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { ok: false, code: 'INVALID_EXTENSION', message: `${label} must be an object` }
  }
  const record = value as Record<string, unknown>
  if (versionAt === 'required') {
    if (!Object.hasOwn(record, 'version')) {
      return { ok: false, code: 'INVALID_EXTENSION', message: `${label} requires version 1` }
    }
    if (record.version !== 1) {
      return {
        ok: false,
        code: 'UNSUPPORTED_VERSION',
        message: `${label} version ${String(record.version)} is not supported (this package supports version 1)`,
      }
    }
  } else if (Object.hasOwn(record, 'version')) {
    return { ok: false, code: 'INVALID_EXTENSION', message: `${label} version is only allowed at the root` }
  }
  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const path = issue?.path.join('.') ?? ''
    const detail = issue?.message ?? 'Invalid extension'
    return {
      ok: false,
      code: 'INVALID_EXTENSION',
      message: path ? `${label} ${path}: ${detail}` : `${label}: ${detail}`,
    }
  }
  return { ok: true, value: parsed.data }
}
