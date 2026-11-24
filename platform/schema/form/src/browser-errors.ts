import {
  checkEdits,
  compileDataSchema,
  SchemaCompileError,
  LIMITS,
  validateRecord,
  validateSubmission,
  type SchemaError,
  type ValidateSubmissionInput,
} from '@loomtiq/schema-core'
import { gateRecord } from './assess.js'

export interface BrowserErrorInput {
  dataSchema: unknown
  uiSchema: unknown
  record: unknown
  mode?: 'edit' | 'submit'
  before?: unknown
  formats?: ValidateSubmissionInput['formats']
  regExp?: ValidateSubmissionInput['regExp']
  engine?: ValidateSubmissionInput['engine']
  maxRecordBytes?: number
  resolver?: ValidateSubmissionInput['resolver']
}

/**
 * Submit mode returns the same `SchemaError[]` as `validateSubmission`.
 * Edit mode runs `checkEdits` and then the same compiled validator.
 * Size is rejected before either walk.
 */
export async function browserErrors(input: BrowserErrorInput): Promise<SchemaError[]> {
  const maxRecordBytes = input.maxRecordBytes ?? LIMITS.maxRecordBytes
  const gated = gateRecord(input.record, maxRecordBytes, () => true)
  if (gated.errors.length > 0) return gated.errors
  const mode = input.mode ?? 'edit'
  if (mode === 'submit') {
    return validateSubmission({
      dataSchema: input.dataSchema,
      uiSchema: input.uiSchema,
      record: input.record,
      formats: input.formats,
      maxRecordBytes,
      engine: input.engine,
      regExp: input.regExp,
      resolver: input.resolver,
    })
  }
  const edits = checkEdits({
    dataSchema: input.dataSchema,
    uiSchema: input.uiSchema,
    before: input.before,
    after: input.record,
  })
  if (edits.length > 0) return edits
  try {
    const validator = compileDataSchema(input.dataSchema, {
      formats: input.formats,
      maxRecordBytes,
      engine: input.engine,
      regExp: input.regExp,
    })
    return validateRecord(validator, input.record)
  } catch (error) {
    if (error instanceof SchemaCompileError) {
      return error.problems.map((item) => ({
        pointer: '',
        keyword: 'schema',
        message: item.message,
        params: { code: item.code },
      }))
    }
    throw error
  }
}
