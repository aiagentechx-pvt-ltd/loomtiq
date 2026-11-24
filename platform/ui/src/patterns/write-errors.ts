/** Structural copy of the write envelope. The form does not import the write package. */
export interface WriteFailure {
  code: string;
  message: string;
  fields?: readonly { field: string; message: string }[];
  conflict?: {
    version: number;
    changedBy: { type: 'user' | 'integration' | 'system' | 'operator'; displayName: string };
    changedAt: string;
    server: unknown;
  };
}

export interface MappedWriteError {
  kind: 'conflict' | 'fields' | 'summary';
  fieldErrors: { field: string; message: string }[];
  summary?: string;
}

export function mapWriteFailure(
  failure: WriteFailure,
  knownFields: readonly string[],
): MappedWriteError {
  if (failure.code === 'WRITE-003' && failure.conflict) {
    return { kind: 'conflict', fieldErrors: [] };
  }
  const known = new Set(knownFields);
  const fieldErrors: { field: string; message: string }[] = [];
  const unknown: string[] = [];
  for (const field of failure.fields ?? []) {
    if (known.has(field.field)) {
      fieldErrors.push({ field: field.field, message: field.message });
    } else {
      unknown.push(field.message);
    }
  }
  if (fieldErrors.length === 0) {
    return { kind: 'summary', fieldErrors, summary: failure.message };
  }
  if (unknown.length > 0) {
    return { kind: 'fields', fieldErrors, summary: unknown.join(' ') };
  }
  return { kind: 'fields', fieldErrors };
}
