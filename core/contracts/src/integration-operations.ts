import { z } from 'zod';
import { commandId, commandIdEnvelope, reference } from './inventory-commands';
import { pageSize, pageToken, quantitySchema, signedQuantitySchema } from './inventory-read';
import { outboundRecordKinds, outboundRecordSchema } from './integration-records';
import { count, id, person } from './purchasing-refs';

export const integrationOperationsPaths = {
  health: '/v1/integration/health',
  deliveries: '/v1/integration/deliveries',
  delivery: '/v1/integration/deliveries/{deliveryId}',
  retry: '/v1/integration/deliveries/retry',
  ignore: '/v1/integration/deliveries/{deliveryId}/ignore',
  postedManually: '/v1/integration/deliveries/{deliveryId}/posted-manually',
  runs: '/v1/integration/runs',
  stockSnapshotPreview: '/v1/integration/connections/{connectionId}/stock-snapshots/preview',
  stockSnapshots: '/v1/integration/connections/{connectionId}/stock-snapshots',
  stockChecks: '/v1/integration/connections/{connectionId}/stock-checks',
  latestStockCheck: '/v1/integration/connections/{connectionId}/stock-checks/latest',
} as const;

/**
 * queued: made by intake, waits for its turn on its ordering key. sending: claimed by the worker.
 * waiting: an attempt failed in a way that retries, and a time is set for the next one.
 * held: the other system's period is closed, or the outcome is unknown and it cannot be looked up.
 * error: stopped after three data tries (the error queue). delivered: the other system has it.
 * ignored and marked_posted: closed by a person. skipped: a reversal of an ignored original, never sent.
 */
export const deliveryStatuses = [
  'queued',
  'sending',
  'waiting',
  'held',
  'error',
  'delivered',
  'ignored',
  'marked_posted',
  'skipped',
] as const;
/** The error queue: what needs a person. */
export const errorQueueStatuses = ['error', 'held'] as const;
/** What a person may retry, ignore or mark posted. The list can be filtered to any of them. */
export const actionableDeliveryStatuses = ['error', 'held', 'waiting'] as const;
export const errorClasses = [
  'data',
  'period_closed',
  'throttled',
  'system_down',
  'unknown_outcome',
] as const;
export const attemptOutcomes = [
  'delivered',
  'found_by_reference',
  'failed',
  'unknown_outcome',
] as const;
/** What a run did: a pass of the sending worker, or a stock check. */
export const runKinds = ['send', 'stock_check'] as const;
export const runTriggers = ['first_try', 'retry'] as const;
export const flowHealths = ['healthy', 'errors', 'off', 'paused'] as const;
export const stockCheckResults = [
  'mismatched',
  'in_flight',
  'unit_differs',
  'only_here',
  'only_there',
] as const;
export const stockCheckTriggers = ['scheduled', 'person'] as const;

export const integrationOperationLimits = {
  retryIdsMax: 100,
  runsShownMax: 100,
  reasonLength: 200,
  yearLength: 10,
  snapshotRowsMax: 20_000,
  snapshotFileBytesMax: 5 * 1024 * 1024,
  snapshotIssuesShownMax: 200,
} as const;

/** The other system's own reference for a sent document (ADR-0012 §3). Kept on the delivery: the ledger is append-only. */
export const externalReferenceSchema = z.object({
  /** The adapter key that sent it. */
  system: z.string().min(1),
  documentNumber: z.string().min(1).nullable(),
  /** Where the other system numbers documents per year. */
  year: z.string().nullable(),
  lines: z.array(
    z.object({ lineNumber: z.number().int().min(1), externalLine: z.string().min(1) }),
  ),
  /** Null when a person marked the delivery posted: no mapping was used. */
  unitMappingsVersion: z.number().int().min(0).nullable(),
  /** True when it was sent while the sandbox switch was on: it never reached the real target. */
  sandbox: z.boolean(),
});

const connectionRef = z.object({ id, name: z.string() });

export const deliveryRowSchema = z.object({
  deliveryId: id,
  connection: connectionRef,
  flowKey: z.enum(outboundRecordKinds),
  movementId: id,
  /** The record's own number or code, for the screen (a goods receipt number, for example). Null when it has none. */
  documentCode: z.string().nullable(),
  businessDate: z.iso.date(),
  status: z.enum(deliveryStatuses),
  errorClass: z.enum(errorClasses).nullable(),
  message: z.string().nullable(),
  dataTries: count,
  /** Failures in a row from the system being down, throttled or unsure (design §10). */
  transientFailures: count,
  attemptCount: count,
  queuedAt: z.iso.datetime(),
  lastAttemptAt: z.iso.datetime().nullable(),
  /** Set while the delivery is waiting. */
  nextAttemptAt: z.iso.datetime().nullable(),
});

/** With no status, the error queue: error and held. */
export const deliveriesQuerySchema = z.object({
  connectionId: id.optional(),
  flowKey: z.enum(outboundRecordKinds).optional(),
  status: z.enum(deliveryStatuses).optional(),
  pageSize,
  pageToken: pageToken.optional(),
});
export const deliveriesSchema = z.object({
  rows: z.array(deliveryRowSchema),
  nextPageToken: pageToken.nullable(),
  /** How many deliveries the error queue holds, whatever the page. */
  openCount: count,
});

export const attemptSchema = z.object({
  attemptNumber: z.number().int().min(1),
  runId: id,
  trigger: z.enum(runTriggers),
  startedAt: z.iso.datetime(),
  finishedAt: z.iso.datetime(),
  outcome: z.enum(attemptOutcomes),
  errorClass: z.enum(errorClasses).nullable(),
  message: z.string().nullable(),
  /** True when it went to the sandbox (design §11). */
  sandbox: z.boolean(),
});

export const deliveryDetailSchema = deliveryRowSchema.extend({
  /** Null while it is not built. In status `error` the message says why; a retry clears the message. */
  record: outboundRecordSchema.nullable(),
  externalReference: externalReferenceSchema.nullable(),
  closedBy: person.nullable(),
  closeReason: z.string().nullable(),
  attempts: z.array(attemptSchema),
});

export const retryDeliveriesSchema = z.object({
  ...commandIdEnvelope,
  deliveryIds: z.array(id).min(1).max(integrationOperationLimits.retryIdsMax),
});
export const ignoreDeliverySchema = z.object({
  ...commandIdEnvelope,
  deliveryId: id,
  reason: z.string().trim().min(1).max(integrationOperationLimits.reasonLength),
});
/** The person posted it in the other system by hand and copies its number here. */
export const markPostedManuallySchema = z.object({
  ...commandIdEnvelope,
  deliveryId: id,
  documentNumber: z.string().trim().pipe(reference),
  year: z
    .string()
    .trim()
    .min(1)
    .max(integrationOperationLimits.yearLength)
    .nullable()
    .default(null),
});
export const deliveryActionResultSchema = z.object({ commandId, deliveryIds: z.array(id) });

/** Newest first, and no more than `runsShownMax`. */
export const runsQuerySchema = z.object({
  connectionId: id.optional(),
  since: z.iso
    .datetime()
    .refine((instant) => !instant.startsWith('0000-'), 'The database has no year 0.'),
});
/**
 * One pass of a worker over a connection: a pass of the intake and sending worker, or a stock check.
 * It counts what it read, sent, failed and could not route. Finished-at is null while the run is open.
 */
export const runsSchema = z.object({
  rows: z.array(
    z.object({
      runId: id,
      connection: connectionRef,
      kind: z.enum(runKinds),
      startedAt: z.iso.datetime(),
      finishedAt: z.iso.datetime().nullable(),
      read: count,
      sent: count,
      failed: count,
      notRouted: count,
    }),
  ),
});

const flowHealthSchema = z.object({
  flowKey: z.enum(outboundRecordKinds),
  health: z.enum(flowHealths),
  sentLast24h: count,
  openErrors: count,
  lastSentAt: z.iso.datetime().nullable(),
});
export const healthSchema = z.object({
  rows: z.array(
    z.object({
      connection: connectionRef,
      adapterKey: z.string(),
      branch: z.object({ id, code: z.string() }),
      paused: z.boolean(),
      sentLast24h: count,
      openErrors: count,
      lastSentAt: z.iso.datetime().nullable(),
      flows: z.array(flowHealthSchema),
    }),
  ),
});

/** Column headings of the stock file, in loomtiq codes (Q3). */
export const stockSnapshotHeaders = {
  itemCode: 'Item code',
  locationCode: 'Location code',
  quantity: 'Quantity',
  unit: 'Unit',
} as const;

/** Form fields sent with the file. takenAt: when the other system's stock was read. */
export const stockSnapshotFieldsSchema = z.object({
  ...commandIdEnvelope,
  takenAt: z.iso.datetime(),
});

export const stockSnapshotIssueSchema = z.object({
  rowNumber: z.number().int().min(1),
  field: z.string().nullable(),
  code: z.string(),
  message: z.string(),
  value: z.string().nullable(),
});
export const stockSnapshotPreviewSchema = z.object({
  rowCount: count,
  issueCount: count,
  issues: z.array(stockSnapshotIssueSchema).max(integrationOperationLimits.snapshotIssuesShownMax),
});
export const stockSnapshotResultSchema = z.object({ commandId, snapshotId: id, rowCount: count });

export const runStockCheckSchema = z.object({ ...commandIdEnvelope });

/** Only rows that do not match are listed; matched rows are counted. A snapshot quantity is never negative. */
export const stockCheckSchema = z.object({
  checkId: id,
  connectionId: id,
  snapshot: z.object({ id, takenAt: z.iso.datetime(), rowCount: count }),
  checkedAt: z.iso.datetime(),
  trigger: z.enum(stockCheckTriggers),
  totals: z.object({
    compared: count,
    matched: count,
    mismatched: count,
    inFlight: count,
    unitDiffers: count,
    onlyHere: count,
    onlyThere: count,
  }),
  rows: z.array(
    z.object({
      itemCode: z.string(),
      locationCode: z.string(),
      /** Can be below zero, as stock here can. */
      here: signedQuantitySchema.nullable(),
      there: quantitySchema.nullable(),
      /** Here less there, when both are in one unit. */
      difference: signedQuantitySchema.nullable(),
      result: z.enum(stockCheckResults),
    }),
  ),
});

export const integrationOperationErrors = {
  deliveryNotOpen: {
    code: 'delivery_not_open',
    message: 'Only a document in error, held or waiting can be retried, ignored or marked posted.',
  },
  deliveryNotFound: {
    code: 'delivery_not_found',
    message: 'This document is not in your branches, or the address is wrong.',
  },
  snapshotInvalid: {
    code: 'stock_snapshot_invalid',
    message: 'The stock file has problems. Preview it to see them.',
  },
  snapshotHeadersWrong: {
    code: 'stock_snapshot_headers_wrong',
    message: 'The stock file does not have the expected column headings.',
  },
  snapshotTooLarge: {
    code: 'stock_snapshot_too_large',
    message: 'The stock file has too many rows.',
  },
  snapshotRowRepeated: {
    code: 'stock_snapshot_row_repeated',
    message: 'This item and location appear twice in the file.',
  },
  takenAtInFuture: {
    code: 'stock_snapshot_taken_in_future',
    message: 'The time the stock was read cannot be in the future.',
  },
  noSnapshot: {
    code: 'stock_snapshot_missing',
    message: 'Upload a stock file from the other system before running a check.',
  },
} as const;

export type DeliveryStatus = (typeof deliveryStatuses)[number];
export type ErrorClass = (typeof errorClasses)[number];
export type ExternalReference = z.infer<typeof externalReferenceSchema>;
export type DeliveryRow = z.infer<typeof deliveryRowSchema>;
export type DeliveriesQuery = z.infer<typeof deliveriesQuerySchema>;
export type Deliveries = z.infer<typeof deliveriesSchema>;
export type Attempt = z.infer<typeof attemptSchema>;
export type DeliveryDetail = z.infer<typeof deliveryDetailSchema>;
export type RetryDeliveries = z.infer<typeof retryDeliveriesSchema>;
export type IgnoreDelivery = z.infer<typeof ignoreDeliverySchema>;
export type MarkPostedManually = z.infer<typeof markPostedManuallySchema>;
export type DeliveryActionResult = z.infer<typeof deliveryActionResultSchema>;
export type RunsQuery = z.infer<typeof runsQuerySchema>;
export type Runs = z.infer<typeof runsSchema>;
export type Health = z.infer<typeof healthSchema>;
export type StockSnapshotFields = z.infer<typeof stockSnapshotFieldsSchema>;
export type StockSnapshotIssue = z.infer<typeof stockSnapshotIssueSchema>;
export type StockSnapshotPreview = z.infer<typeof stockSnapshotPreviewSchema>;
export type StockSnapshotResult = z.infer<typeof stockSnapshotResultSchema>;
export type RunStockCheck = z.infer<typeof runStockCheckSchema>;
export type StockCheck = z.infer<typeof stockCheckSchema>;
