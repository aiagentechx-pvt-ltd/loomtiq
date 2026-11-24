import { compileDataSchema, validateRecord, validateSubmission, type SchemaError, type ValidateSubmissionInput } from '@loomtiq/schema-core'

/** Example host API. The browser is not the authority (S-2). */
export async function validateHostSubmission(input: ValidateSubmissionInput): Promise<SchemaError[]> {
  return validateSubmission(input)
}

export function validateHostRecord(dataSchema: unknown, record: unknown): SchemaError[] {
  return validateRecord(compileDataSchema(dataSchema), record)
}
