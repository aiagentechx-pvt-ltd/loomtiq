# QA-T00: Contract: inspection request and the inspector worklist

Drafted by the task-planner agent (30 Nov 2026). **Status: draft; ready when PUR-T00 is merged** (it exports the shared helpers). **Planner (30 Nov): the answers in [PUR-T00](../purchasing/PUR-T00-purchase-order-and-expected-receipt-contract.md#planners-answers-30-nov-2026-binding-for-every-pur-and-qa-task) settle every open question and bind this task. "Draft" here means only "wait for the tasks named".**

Plain words: an **inspection request** asks for a lot (or some of its units) to be inspected. It comes from the goods-receipt event, from the screen, or from an import. It describes its own lot (item, supplier, quantity, supplier's lot code, unit labels), so quality works with no purchasing or inventory. The **worklist** is the inspector's queue of requests by state.

| Field | Value |
| --- | --- |
| Module | `core/contracts` only |
| Goal | The request shapes and commands, and the worklist read the inspector screen needs |
| Contract | The schemas below. Quantities use `quantitySchema` / `positiveQuantity` |
| Generator | None |
| Copy this | PUR-T00's `purchasing-commands.ts` and `purchasing-read.ts` (the `refine`s, `isNewOrChange` style, error constants, page shapes). Spec style: `core/contracts/tests/purchasing.spec.ts` |
| Depends on | PUR-T00 merged |
| Size | Medium: about 150 lines of contract plus 150 of tests. **Stop rule: over 450 lines, stop and tell the planner.** |

## The contract (draft)

File `core/contracts/src/quality-request.ts`:

~~~ts
import { z } from 'zod';
import { code, commandId, inventoryCommandLimits, inventoryCommandMessages, positiveQuantity, reference } from './inventory-commands';
import { pageSize, pageToken, quantitySchema } from './inventory-read';

export const qualityLimits = { reasonLength: 200 } as const;

export const qualityReadPaths = { worklist: '/v1/quality/worklist' } as const;

export const qualityMessages = {
  reasonRequired: 'Give a reason.',
  reasonTooLong: `A reason is at most ${qualityLimits.reasonLength} characters.`,
  version: 'The version is a whole number from 1.',
  sourceDocumentRequired: 'A request from a goods receipt names its document.',
} as const;

/** incoming: new material. retest: material inspected again. ad_hoc: someone asked. */
export const inspectionKinds = ['incoming', 'retest', 'ad_hoc'] as const;
/** Q9: a daily retest-date job would be a fourth source; not added until the planner decides. */
export const inspectionSources = ['goods_receipt', 'manual', 'import'] as const;
export const inspectionRequestStates = [
  'needs_standard', 'requested', 'ready', 'in_progress', 'awaiting_decision', 'decided', 'cancelled',
] as const;
export const inspectionPriorities = ['normal', 'urgent'] as const; // Q9

const id = z.uuid();
const version = z.number().int().min(1, qualityMessages.version);
const person = z.object({ id, name: z.string() });
const namedRef = z.object({ id, code: z.string(), name: z.string() });
const variantRef = z.object({ id, code: z.string(), label: z.string() });

/** All strings: the document may belong to a module this tenant does not run. */
export const inspectionSourceDocumentSchema = z.object({
  module: code,
  type: code,
  id: reference,
  lineId: reference.nullable(),
});

/** The request describes its own lot. */
export const inspectionLotSchema = z.object({
  lotCode: reference,
  quantity: positiveQuantity,
  /** Drums, boxes, bags, pallets: whatever can be sampled. Empty when the plan counts pieces. */
  units: z
    .array(z.object({ label: reference, typeKey: code, quantity: positiveQuantity.nullable() }))
    .max(inventoryCommandLimits.linesMax),
});

export const createInspectionRequestSchema = z
  .object({
    commandId,
    kind: z.enum(inspectionKinds),
    source: z.enum(inspectionSources),
    sourceDocument: inspectionSourceDocumentSchema.nullable(),
    itemId: id,
    variantId: id.nullable(),
    supplierId: id.nullable(),
    lot: inspectionLotSchema,
    /** A business date. Null: the standard's turnaround decides. */
    dueDate: z.iso.date().nullable(),
    priority: z.enum(inspectionPriorities).default('normal'),
    /** A re-inspection after rework points at the request it follows. */
    previousRequestId: id.nullable(),
    note: z.string().max(inventoryCommandLimits.noteLength, inventoryCommandMessages.noteTooLong).nullable().default(null),
  })
  .refine((command) => command.source !== 'goods_receipt' || command.sourceDocument !== null, {
    message: qualityMessages.sourceDocumentRequired,
    path: ['sourceDocument'],
  });

const reason = z.string().trim().min(1, qualityMessages.reasonRequired).max(qualityLimits.reasonLength, qualityMessages.reasonTooLong);

export const cancelInspectionRequestSchema = z.object({ commandId, requestId: id, expectedVersion: version, reason });
/** The material is at the inspection place. Which permission allows it is Q9. */
export const markRequestReadySchema = z.object({ commandId, requestId: id, expectedVersion: version });

export const inspectionRequestResultSchema = z.object({
  commandId,
  requestId: id,
  version,
  state: z.enum(inspectionRequestStates),
});

export const worklistQuerySchema = z.object({
  state: z.enum(inspectionRequestStates).optional(),
  kind: z.enum(inspectionKinds).optional(),
  search: z.string().optional(),
  dueTo: z.iso.date().optional(),
  /** The person who started the inspection. */
  inspectorId: id.optional(),
  pageSize,
  pageToken: pageToken.optional(),
});

export const worklistRowSchema = z.object({
  requestId: id,
  number: z.string(),
  version,
  kind: z.enum(inspectionKinds),
  source: z.enum(inspectionSources),
  state: z.enum(inspectionRequestStates),
  priority: z.enum(inspectionPriorities),
  item: namedRef,
  variant: variantRef.nullable(),
  supplier: namedRef.nullable(),
  lot: z.object({ code: z.string(), quantity: quantitySchema }),
  dueDate: z.iso.date().nullable(),
  /** Decided by the server from the branch business date. */
  isOverdue: z.boolean(),
  concessionAsked: z.boolean(),
  /** Null while the state is needs_standard. */
  standard: z.object({ id, name: z.string(), version: z.number().int().min(1) }).nullable(),
  /** The person who started the inspection; null until then. */
  inspector: person.nullable(),
});

export const worklistPageSchema = z.object({
  rows: z.array(worklistRowSchema),
  nextPageToken: z.string().nullable(),
  /** One entry per state, for the tabs. Counts ignore the `state` filter but follow the other filters. */
  countsByState: z.array(z.object({ state: z.enum(inspectionRequestStates), count: z.number().int().min(0) })),
});

export type CreateInspectionRequestInput = z.infer<typeof createInspectionRequestSchema>;
export type CancelInspectionRequestInput = z.infer<typeof cancelInspectionRequestSchema>;
export type MarkRequestReadyInput = z.infer<typeof markRequestReadySchema>;
export type InspectionRequestResult = z.infer<typeof inspectionRequestResultSchema>;
export type WorklistQuery = z.infer<typeof worklistQuerySchema>;
export type WorklistRow = z.infer<typeof worklistRowSchema>;
export type WorklistPage = z.infer<typeof worklistPageSchema>;
~~~

**Hand-off to the goods-receipt event.** The handler of `purchasing.goods_receipt_confirmed.v1` calls `createInspectionRequestSchema` with `source: 'goods_receipt'` and a `commandId` derived from the event id and line id. That handler is a later backend task.

**Permission keys named here (declared by the backend task):** `quality.request.view / save / cancel`. `MarkRequestReady` uses `quality.request.save` until the planner decides (Q9).

## Files

Create: `core/contracts/src/quality-request.ts`, `core/contracts/tests/quality-request.spec.ts`. Change: `index.ts` (after the purchasing block). Don't touch any other file.

## Acceptance criteria and checks

Name tests `QA-T00 TC<n>`.

- **AC1** *Given* a create body, *when* parsed, *then* a lot describes itself.
  - **TC1** (unit) A good body from the screen passes; `priority` defaults to `normal`, `note` to null. A lot with a blank code, a quantity of `"0"`, and 501 units are each rejected naming the field.
  - **TC2** (unit) `source: 'goods_receipt'` with a null `sourceDocument` is rejected naming `sourceDocument`; `manual` with a null document passes. A body with no `itemId` is rejected.
  - **TC3** (unit) A request with no supplier and no variant passes (standalone, and items without variants).
- **AC2** *Given* cancel and mark-ready, *then* they carry the version.
  - **TC4** (unit) Cancel needs a non-blank reason of at most 200 characters; both commands need `expectedVersion` of at least 1 and a version 7 `commandId`.
- **AC3** *Given* the worklist read, *when* parsed, *then* rows and counts hold.
  - **TC5** (unit) The query defaults the page size to 50, rejects 501, and rejects an unknown state or kind.
  - **TC6** (unit) A page with `countsByState` for every state passes; a row with a quantity as a JavaScript number is rejected; `standard` and `inspector` may be null.
- **AC4** The constants are the design's.
  - **TC7** (unit) `inspectionRequestStates` has the seven states in the design's order; `inspectionSources` has exactly goods_receipt, manual, import.
- **AC5** Checks: lint, typecheck, test, clean-dist build (delete `core/contracts/dist`, then `nx run core-contracts:build --skip-nx-cache`), `node tools/readability/check-baselines.mjs`, `pnpm readability:knip-jscpd` (a name knip reports unused: stop and tell the planner), and the quality word check on the new file (`git grep -n -i -w -E "apparel|fabric|garment|shade|dye|four.point|yarn|roll|rolls|cone|erp|textile|paint|paints" -- core/contracts/src/quality-request.ts` prints nothing).

## Out of scope

Standards, sampling plans (QA-T00b). Capture and results (QA-T00c). Lot result and disposition (QA-T00d). A request detail read. Assigning an inspector. Test-type tabs. The retest-date job source (Q9). Links to inventory lot and handling-unit ids (Q6). Endpoint paths for commands.

=====
