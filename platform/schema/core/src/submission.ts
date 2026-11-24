import { compileDataSchema, SchemaCompileError, validateCompiled } from './compile.js'
import { checkEdits } from './edits.js'
import { recordGuards } from './guards.js'
import { LIMITS } from './limits.js'
import { validateLookups } from './lookups.js'
import { errorOf, type SchemaError } from './problem.js'
import type { ValidateSubmissionInput } from './types.js'

/**
 * Create-mode validation. Size and unsafe keys are checked first. Read-only and
 * unplaced fields are refused before schema validation.
 */
export async function validateSubmission(input: ValidateSubmissionInput): Promise<SchemaError[]> {
  const maxBytes = input.maxRecordBytes ?? LIMITS.maxRecordBytes
  const guards = recordGuards(input.record, maxBytes)
  if (guards.length > 0) return guards

  const edits = checkEdits({
    dataSchema: input.dataSchema,
    uiSchema: input.uiSchema,
    after: input.record,
  })
  if (edits.length > 0) return edits

  let validator
  try {
    validator = compileDataSchema(input.dataSchema, {
      formats: input.formats,
      maxRecordBytes: maxBytes,
      regExp: input.regExp,
      engine: input.engine,
    })
  } catch (error) {
    // Stryker disable next-line ConditionalExpression: compileDataSchema only throws SchemaCompileError
    if (error instanceof SchemaCompileError) {
      return error.problems.map((item) => errorOf('', 'schema', item.message, { code: item.code }))
    }
    throw error
  }
  // Stryker disable next-line BooleanLiteral: recordGuards already ran, so this flag does not change the result
  const schemaErrors = validateCompiled(validator, input.record, false)
  if (!input.resolver) return schemaErrors
  const lookupErrors = await validateLookups({
    dataSchema: input.dataSchema,
    record: input.record,
    resolver: input.resolver,
    sourceLabels: input.sourceLabels,
  })
  return [...schemaErrors, ...lookupErrors]
}
