import { checkConsistency, gridLayoutSchema, type GridLayout } from '@loomtiq/schema-core'
import { buildColumns, type ColumnModel } from './columns.js'

export type ValidatedGrid =
  | { ok: true; layout: GridLayout; columns: ColumnModel[]; warnings: string[] }
  | { ok: false; messages: string[] }

export function validateGrid(
  dataSchema: unknown,
  layout: unknown,
  virtualColumns: readonly string[] | undefined,
  displays?: readonly string[],
): ValidatedGrid {
  const parsed = gridLayoutSchema.safeParse(layout)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return { ok: false, messages: [issue?.message ?? 'This grid layout is not valid'] }
  }
  const report = checkConsistency(
    { dataSchema, gridLayout: layout },
    { virtualColumns: virtualColumns ?? [], displays, designer: false },
  )
  if (report.errors.length > 0) {
    return { ok: false, messages: unique(report.errors.map((error) => error.message)) }
  }
  const schema = isRecord(dataSchema) ? dataSchema : {}
  return {
    ok: true,
    layout: parsed.data,
    columns: buildColumns(parsed.data, schema),
    warnings: unique(report.warnings.map((warning) => warning.message)),
  }
}

function unique(values: string[]): string[] {
  return [...new Set(values)]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
