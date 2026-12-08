import { z } from 'zod';

/** Stable write-API codes. Permission failures stay AUTH-005 from the catalogue guard. */
export const WriteErrorCode = {
  invalid: 'WRITE-001',
  notFound: 'WRITE-002',
  conflict: 'WRITE-003',
  inUse: 'WRITE-004',
  /** Same commandId with different content (ADR-0008). */
  idempotencyConflict: 'idempotency_conflict',
} as const;

export type WriteErrorCode = (typeof WriteErrorCode)[keyof typeof WriteErrorCode];

const STATUS: Record<WriteErrorCode, number> = {
  'WRITE-001': 400,
  'WRITE-002': 404,
  'WRITE-003': 409,
  'WRITE-004': 409,
  idempotency_conflict: 409,
};

/** One dialog row. `key` is not shown. `label` is the only column. */
export const whereUsedItemSchema = z.object({
  key: z.string(),
  label: z.string(),
});

export type WhereUsedItem = z.infer<typeof whereUsedItemSchema>;

export const fieldErrorSchema = z.object({
  field: z.string(),
  message: z.string(),
});

export type FieldError = z.infer<typeof fieldErrorSchema>;

/** `integration` is the screen word. The audit actor type is `integrator`. */
export const changedBySchema = z.object({
  type: z.enum(['user', 'integration', 'system', 'operator']),
  displayName: z.string(),
});

export type ChangedBy = z.infer<typeof changedBySchema>;

export const conflictBodySchema = z.object({
  version: z.number().int().positive(),
  changedBy: changedBySchema,
  changedAt: z.string(),
  server: z.unknown(),
});

export type ConflictBody = z.infer<typeof conflictBodySchema>;

export const writeFailureSchema = z.object({
  code: z.string(),
  message: z.string(),
  fields: z.array(fieldErrorSchema).optional(),
  conflict: conflictBodySchema.optional(),
  whereUsed: z.array(whereUsedItemSchema).optional(),
});

export type WriteFailureBody = z.infer<typeof writeFailureSchema>;

export const writeSuccessSchema = z.object({
  data: z.unknown(),
  whereUsed: z.array(whereUsedItemSchema).optional(),
});

export type WriteSuccessBody = z.infer<typeof writeSuccessSchema>;

const MESSAGES: Record<WriteErrorCode, string> = {
  'WRITE-001': 'The request is not valid.',
  'WRITE-002': 'The record was not found.',
  'WRITE-003': 'Your save was not applied.',
  'WRITE-004': 'This record is still in use.',
  idempotency_conflict: 'This command id was already used with different content.',
};

export function writeErrorMessage(code: WriteErrorCode): string {
  return MESSAGES[code];
}

export class WriteError extends Error {
  readonly status: number;
  readonly fields?: readonly FieldError[];
  readonly conflict?: ConflictBody;
  readonly whereUsed?: readonly WhereUsedItem[];

  constructor(
    readonly code: WriteErrorCode,
    message: string,
    extra?: {
      fields?: readonly FieldError[];
      conflict?: ConflictBody;
      whereUsed?: readonly WhereUsedItem[];
    },
  ) {
    super(message);
    this.name = 'WriteError';
    this.status = STATUS[code];
    this.fields = extra?.fields;
    this.conflict = extra?.conflict;
    this.whereUsed = extra?.whereUsed;
  }

  toBody(): WriteFailureBody {
    return {
      code: this.code,
      message: this.message,
      ...(this.fields && this.fields.length > 0 ? { fields: [...this.fields] } : {}),
      ...(this.conflict ? { conflict: this.conflict } : {}),
      ...(this.whereUsed && this.whereUsed.length > 0 ? { whereUsed: [...this.whereUsed] } : {}),
    };
  }
}

export function fieldsFromIssues(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): FieldError[] {
  return issues.map((issue) => ({ field: fieldPath(issue.path), message: issue.message }));
}

function fieldPath(path: readonly PropertyKey[]): string {
  if (path.length === 0) {
    return 'body';
  }
  let name = '';
  for (const part of path) {
    if (typeof part === 'number') {
      name += `[${part}]`;
      continue;
    }
    const text = String(part);
    name = name.length === 0 ? text : `${name}.${text}`;
  }
  return name;
}

/** Browser clients use this when the response body is missing or not a write failure. */
export const fallbackWriteFailure: WriteFailureBody = {
  code: WriteErrorCode.invalid,
  message: writeErrorMessage(WriteErrorCode.invalid),
};

/** A refused write for in-memory APIs and mapped HTTP failures. */
export function writeRefusal(
  error: { code: string; message: string },
  field?: string,
): { ok: false; failure: WriteFailureBody } {
  return {
    ok: false,
    failure: {
      code: error.code,
      message: error.message,
      ...(field ? { fields: [{ field, message: error.message }] } : {}),
    },
  };
}

/** Fills a `{id}`-style path token. */
export function withPathId(path: string, placeholder: string, id: string): string {
  return path.replace(placeholder, encodeURIComponent(id));
}

type JsonBody = { json: () => Promise<unknown> };

/** Maps a non-2xx write response to a failure body. */
export async function readWriteFailure(response: JsonBody): Promise<WriteFailureBody> {
  const parsed = writeFailureSchema.safeParse(await response.json().catch(() => null));
  return parsed.success ? parsed.data : fallbackWriteFailure;
}

/** Reads the `data` field of a write-success envelope. */
export async function readWriteSuccessData(response: JsonBody): Promise<unknown> {
  return writeSuccessSchema.parse(await response.json()).data;
}
