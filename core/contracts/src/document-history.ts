import { z } from 'zod';

export const documentHistoryLimits = { pageSizeDefault: 50, pageSizeMax: 100 } as const;

/** One read per document, each behind that document's view permission. */
export const documentHistoryPaths = {
  purchaseOrder: '/v1/purchasing/purchase-orders/{documentId}/history',
  expectedReceipt: '/v1/purchasing/expected-receipts/{documentId}/history',
  goodsReceipt: '/v1/purchasing/goods-receipts/{documentId}/history',
  materialRequest: '/v1/inventory/material-requests/{documentId}/history',
} as const;

/** Fields the write pipeline adds to audited rows. They describe the write, not the document. */
export const historyPipelineFields = ['write_outcome', 'where_used'] as const;
/** The write outcome of a save refused as stale. Its change set changed nothing. */
export const refusedWriteOutcome = 'conflict';

export const historyActorTypes = ['user', 'integrator', 'system', 'operator'] as const;
export const historyActions = ['insert', 'update', 'delete'] as const;

export const documentHistoryQuerySchema = z.object({
  pageSize: z.coerce
    .number()
    .int()
    .min(1)
    .max(documentHistoryLimits.pageSizeMax)
    .default(documentHistoryLimits.pageSizeDefault),
  /** The token from the previous page. */
  pageToken: z.string().min(1).optional(),
});

export const documentHistoryRowSchema = z.object({
  id: z.uuid(),
  /** Rows written by one command share it. */
  changeSetId: z.uuid(),
  /** A UTC instant; screens show it in the branch time zone. */
  occurredAt: z.iso.datetime(),
  actorType: z.enum(historyActorTypes),
  /** The name of whoever made the change, as it was then. */
  actorLabel: z.string(),
  action: z.enum(historyActions),
  /** The stored field name, such as `state`. Screens put it into words. */
  fieldName: z.string(),
  /**
   * The value as text for showing. A value stored in parts comes as JSON text, which a screen may put
   * into words. Null: that side has no value.
   */
  before: z.string().nullable(),
  after: z.string().nullable(),
});

export const documentHistoryPageSchema = z.object({
  rows: z.array(documentHistoryRowSchema).max(documentHistoryLimits.pageSizeMax),
  nextPageToken: z.string().nullable(),
});

export type DocumentHistoryQuery = z.infer<typeof documentHistoryQuerySchema>;
export type DocumentHistoryRow = z.infer<typeof documentHistoryRowSchema>;
export type DocumentHistoryPage = z.infer<typeof documentHistoryPageSchema>;

/** A stored audit row as `listRecordHistory` returns it. Typed here so contracts import no platform code. */
export interface StoredHistoryEntry {
  readonly id: string;
  readonly changeSetId: string;
  readonly occurredAt: string;
  readonly actorType: string;
  readonly actorLabel: string;
  readonly action: string;
  readonly fieldName: string;
  readonly before: unknown;
  readonly after: unknown;
}

/** Text for one stored value: text stays as it is, null stays null, anything else becomes its JSON text. */
export function historyValueText(value: unknown): string | null {
  if (value === null) return null;
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

const isPipelineField = (fieldName: string) =>
  historyPipelineFields.some((pipelineField) => pipelineField === fieldName);

/**
 * Turns one stored page into the read. It drops every change set whose `write_outcome` is
 * `refusedWriteOutcome`, drops the `historyPipelineFields` rows, turns values into text, and
 * parses the result with `documentHistoryPageSchema`. Purchasing and inventory both call it.
 */
export function toDocumentHistoryPage(page: {
  readonly items: readonly StoredHistoryEntry[];
  readonly nextCursor: string | null;
}): DocumentHistoryPage {
  const refusedChangeSets = new Set(
    page.items
      .filter((entry) => entry.fieldName === 'write_outcome' && entry.after === refusedWriteOutcome)
      .map((entry) => entry.changeSetId),
  );
  const rows = page.items
    .filter(
      (entry) => !refusedChangeSets.has(entry.changeSetId) && !isPipelineField(entry.fieldName),
    )
    .map((entry) => ({
      id: entry.id,
      changeSetId: entry.changeSetId,
      occurredAt: entry.occurredAt,
      actorType: entry.actorType,
      actorLabel: entry.actorLabel,
      action: entry.action,
      fieldName: entry.fieldName,
      before: historyValueText(entry.before),
      after: historyValueText(entry.after),
    }));
  return documentHistoryPageSchema.parse({ rows, nextPageToken: page.nextCursor });
}
