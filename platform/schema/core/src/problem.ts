export interface SchemaProblem {
  level: 'error' | 'warning'
  code: string
  pointer: string
  message: string
}

export interface SchemaError {
  pointer: string
  keyword: string
  message: string
  params: Record<string, unknown>
}

export function problem(
  level: 'error' | 'warning',
  code: string,
  pointer: string,
  message: string,
): SchemaProblem {
  return { level, code, pointer, message }
}

export function errorOf(
  pointer: string,
  keyword: string,
  message: string,
  params: Record<string, unknown> = {},
): SchemaError {
  return { pointer, keyword, message, params }
}
