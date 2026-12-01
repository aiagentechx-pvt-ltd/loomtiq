# DEMO-C1: Slice contracts (inventory receive result, disposition id, locations, tracking policy; quality disposition; party; purchasing paths)

| Field | Value |
| --- | --- |
| Module | `core/contracts` only |
| Goal | The shapes every lane needs exist and are merged first: the receive result carries each stock key; a status change can carry a disposition id; locations and the tracking policy have commands; an inspection request names its stock key; quality has the slice's disposition (QA-T00d's words, trimmed to release and reject); parties exist; purchasing's goods receipt endpoints have paths |
| Contract | The zod below is the contract. Copy it, changing only what the compiler forces |
| Generator | None |
| Copy this | `core/contracts/src/quality-request.ts` and `purchasing-commands.ts` (file shape, error constants, messages); `core/contracts/tests/quality-request.spec.ts` (test shape); `item-master.ts` (audit fields) |
| Depends on | Nothing (QA-T00, PUR-T00/T00b, MD-T00 are merged) |
| Size | Small: about 170 lines of source (stop at 260) |

**Design decisions**
1. Everything is additive. Existing specs (`inventory-commands.spec.ts`, `inventory-read.spec.ts`, `quality-request.spec.ts`, `purchasing*.spec.ts`) pass unchanged.
2. `dispositionActions` is `['release', 'reject']` here. QA-T00d later widens it. `dispositionStates` is QA-T00d's full list; the slice only produces `posted` and `recorded`.
3. The slice decides in one step. QA-T00d's save, submit and approve chain replaces `decideDispositionSchema` later, and keeps `movementId` on the result.
4. `expectedRequestVersion` is the inspection request's version. The slice has no earlier disposition to version.
5. The apparel pack reads `blocked` + `rejected` as "Rejected", so a reject moves stock to `blocked` with reason `rejected`.
6. `purchasingCommandPaths` holds only the goods receipt paths. PO and expected receipt are seeded in code, with no endpoint.

**Contract (draft)**

In `core/contracts/src/inventory-commands.ts`, add `locationCode` to `inventoryCommandMessages`, add the five entries below to `inventoryCommandErrors`, change `changeStatusCommandSchema`, and add the rest after `movementResultSchema`:

~~~ts
// inventoryCommandMessages gains:
//   locationCode: 'A location code uses letters, digits, dots, underscores and hyphens.',
// inventoryCommandErrors gains:
//   insufficientStock:  { code: 'insufficient_stock',  message: 'There is not enough unreserved stock at this stock key.' },
//   dispositionRequired:{ code: 'disposition_required',message: 'Stock leaves "awaiting_qc" only through a quality disposition.' },
//   unitNotConvertible: { code: 'unit_not_convertible',message: 'This unit has no conversion to the item base unit.' },
//   notSupportedYet:    { code: 'not_supported_yet',   message: 'Lots, handling units and variants are not supported yet.' },
//   routeNotAllowed:    { code: 'route_not_allowed',   message: 'A movement of this type cannot go between these locations.' },

export const changeStatusCommandSchema = z.object({
  ...commandEnvelope,
  reasonCode: code,
  /** Quality's disposition. Stock leaves "awaiting_qc" only with one; the server checks that (ADR-0026 Q1). */
  dispositionId: id.nullable().default(null),
  lines: linesOf(changeStatusLineSchema),
});

/** After movementResultSchema. One entry per command line, in the command's order. */
export const receiveResultSchema = movementResultSchema.extend({
  lines: z.array(
    z.object({
      lineId: id,
      itemId: id,
      variantId: id.nullable(),
      toStockKeyId: id,
      status: z.enum(stockStatuses),
      statusReason: code.nullable(),
    }),
  ),
});

/** Version 0 of the tracking policy (inventory design 6.1): only the inspection flag. */
export const setInspectionRequiredSchema = z.object({
  commandId,
  itemId: id,
  inspectionRequired: z.boolean(),
});
export const trackingPolicyResultSchema = z.object({
  commandId,
  itemId: id,
  inspectionRequired: z.boolean(),
});

export const physicalLocationTypes = ['storage', 'receiving', 'staging', 'quality', 'production'] as const;
export const createLocationSchema = z.object({
  commandId,
  parentId: id.nullable(),
  locationType: z.enum(physicalLocationTypes),
  code: z
    .string()
    .min(1)
    .max(inventoryCommandLimits.codeLength)
    .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, inventoryCommandMessages.locationCode),
  name: z.string().trim().min(1).max(200),
});
export const locationResultSchema = z.object({ commandId, locationId: id, path: z.string() });

export const inventoryCommandPaths = {
  trackingPolicy: '/v1/inventory/tracking-policy',
  location: '/v1/inventory/locations',
} as const;

export type ReceiveResult = z.infer<typeof receiveResultSchema>;
export type SetInspectionRequiredInput = z.infer<typeof setInspectionRequiredSchema>;
export type CreateLocationInput = z.infer<typeof createLocationSchema>;
~~~

In `core/contracts/src/inventory-read.ts` (after the `id` constant), add `locations: '/v1/inventory/locations'` to `inventoryReadPaths`, then:

~~~ts
export const locationRowSchema = z.object({
  id,
  code: z.string(),
  name: z.string(),
  type: z.string(),
  path: z.string(),
});
export const locationListQuerySchema = z.object({ type: z.string().optional() });
export const locationListSchema = z.object({ rows: z.array(locationRowSchema) });
export type LocationRow = z.infer<typeof locationRowSchema>;
export type LocationList = z.infer<typeof locationListSchema>;
~~~

In `core/contracts/src/quality-request.ts`, add `request: '/v1/quality/requests/{requestId}'` to `qualityReadPaths`. In `createInspectionRequestSchema`'s object, add:

~~~ts
    /** Inventory's stock key of the lot, as text, so quality works with inventory switched off. Null when there is none. */
    stockKeyId: reference.nullable().default(null),
~~~

New `core/contracts/src/quality-result.ts` (the slice of QA-T00d):

~~~ts
import { z } from 'zod';
import { commandId } from './inventory-commands';
import { qualityLimits, qualityMessages } from './quality-request';

/** The slice has two actions. QA-T00d adds hold, rework and use_as_is. */
export const dispositionActions = ['release', 'reject'] as const;
/** The slice produces `posted` (stock moved) and `recorded` (no stock key to move). */
export const dispositionStates = [
  'draft', 'submitted', 'awaiting_approval', 'approved', 'posting', 'posted', 'recorded', 'refused', 'cancelled',
] as const;
export const postingStates = ['not_applicable', 'pending', 'posted', 'failed'] as const;

export const qualityCommandPaths = {
  disposition: '/v1/quality/requests/{requestId}/disposition',
} as const;

export const dispositionMessages = { rejectNeedsReason: 'Say why the lot is rejected.' } as const;

export const qualityDecisionErrors = {
  requestNotReady: { code: 'request_not_ready', message: 'The request is not waiting for a decision.' },
  stockNotInHold: { code: 'stock_not_in_hold', message: 'The stock is no longer on hold, so it cannot be changed.' },
} as const;

const id = z.uuid();
const version = z.number().int().min(1, qualityMessages.version);
const reason = z
  .string()
  .trim()
  .min(1, qualityMessages.reasonRequired)
  .max(qualityLimits.reasonLength, qualityMessages.reasonTooLong);

/** One step: no draft, no approval. Replaced by QA-T00d's save, submit and approve. */
export const decideDispositionSchema = z
  .object({
    commandId,
    requestId: id,
    expectedRequestVersion: version,
    action: z.enum(dispositionActions),
    reason: reason.nullable().default(null),
  })
  .refine((command) => command.action !== 'reject' || command.reason !== null, {
    message: dispositionMessages.rejectNeedsReason,
    path: ['reason'],
  });

export const dispositionResultSchema = z.object({
  commandId,
  dispositionId: id,
  version,
  state: z.enum(dispositionStates),
  movementId: id.nullable(),
});

export type DecideDispositionInput = z.infer<typeof decideDispositionSchema>;
export type DispositionResult = z.infer<typeof dispositionResultSchema>;
~~~

New `core/contracts/src/party-master.ts`:

~~~ts
import { z } from 'zod';

export const partyLimits = { codeLength: 40, nameLength: 200, lookupIdsMax: 200 } as const;
/** Supplier first. Customer and subcontractor come later. */
export const partyRoles = ['supplier'] as const;

export const partyMessages = {
  codeRequired: 'Code is required.',
  codeShape: 'Code uses letters, digits, dots, underscores and hyphens.',
  nameRequired: 'Name is required.',
  codeTaken: 'Another party already has this code.',
  notFound: 'The party was not found.',
} as const;

const code = z
  .string()
  .min(1, partyMessages.codeRequired)
  .max(partyLimits.codeLength)
  .regex(/^[A-Za-z0-9][A-Za-z0-9._-]*$/, partyMessages.codeShape);
const name = z
  .string()
  .max(partyLimits.nameLength)
  .refine((value) => value.trim().length > 0, partyMessages.nameRequired);

export const createPartySchema = z.object({ code, name, role: z.enum(partyRoles).default('supplier') });

export const partySchema = z.object({
  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  role: z.enum(partyRoles),
  active: z.boolean(),
  version: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  createdBy: z.uuid(),
  updatedAt: z.iso.datetime(),
  updatedBy: z.uuid(),
});

export type CreatePartyInput = z.infer<typeof createPartySchema>;
export type PartyData = z.infer<typeof partySchema>;
~~~

In `core/contracts/src/purchasing-commands.ts`, add:

~~~ts
export const purchasingCommandPaths = {
  goodsReceiptDraft: '/v1/purchasing/goods-receipts',
  confirmGoodsReceipt: '/v1/purchasing/goods-receipts/{goodsReceiptId}/confirm',
  discardGoodsReceiptDraft: '/v1/purchasing/goods-receipts/{goodsReceiptId}/discard',
} as const;
~~~

Export every new name from `core/contracts/src/index.ts` (it lists names one by one, so add them there; the barrel is in the same module).

**Files:** Create `src/quality-result.ts`, `src/party-master.ts`, `tests/quality-result.spec.ts`, `tests/party-master.spec.ts`. Change `src/inventory-commands.ts`, `src/inventory-read.ts`, `src/quality-request.ts`, `src/purchasing-commands.ts`, `src/index.ts`, `tests/inventory-commands.spec.ts` (new cases only), `tests/inventory-read.spec.ts` (new cases only), `tests/quality-request.spec.ts` (new cases only). Don't touch any other module.

**Acceptance criteria and tests** (name each test `DEMO-C1 TC<n>`)
- **AC1** *Given* a receive result, *when* it is parsed, *then* each line carries its stock key and status.
  - **TC1** (unit) A result with two lines in order parses; a line with no `toStockKeyId` or an unknown status is refused.
- **AC2** *Given* a status change, *when* it has no `dispositionId`, *then* it still parses and the field is null; a UUID is kept.
  - **TC2** (unit) Both cases.
- **AC3** *Given* the tracking policy and location commands, *when* they are parsed, *then* bad values are refused.
  - **TC3** (unit) `inspectionRequired` must be boolean. A location type `supplier` (virtual) is refused. A code of 41 characters or `-x` is refused. A blank name is refused.
- **AC4** *Given* an old inspection request payload, *when* it is parsed, *then* `stockKeyId` defaults to null.
  - **TC4** (unit) The existing valid sample still parses, with `stockKeyId` null. A sample with a text stock key keeps it.
- **AC5** *Given* a disposition decision, *when* it rejects with no reason, *then* it is refused.
  - **TC5** (unit) `reject` with no reason fails on `reason` with the contract message. `release` with no reason passes. A fifth action `hold` is refused (the slice has two).
  - **TC6** (unit) The result accepts `posted` with a movement id and `recorded` with null.
- **AC6** *Given* a party, *when* it is parsed, *then* the same code rules as items apply.
  - **TC7** (unit) A blank name, a code with a space, a 41-character code and an unknown role are refused. The role defaults to `supplier`.
- **AC7** *Given* the location list and purchasing paths, *when* they are read, *then* they match the endpoints.
  - **TC8** (unit) `inventoryReadPaths.locations` equals `inventoryCommandPaths.location`. The three `purchasingCommandPaths` strings start with `/v1/purchasing/goods-receipts`. `locationListSchema` accepts an empty list.
- **AC8** Checks.
  - **TC9** (manual) `pnpm exec nx run core-contracts:lint`, `:typecheck`, `:test`; the existing contract specs pass unchanged; clean build (delete `core/contracts/dist`, then `pnpm exec nx run core-contracts:build --skip-nx-cache`); `node tools/readability/check-baselines.mjs`; `pnpm readability:knip-jscpd` (a name knip reports unused: stop and tell the planner); word check `git grep -n -i -w -E "apparel|fabric|garment|shade|dye|four.point|yarn|roll|rolls|cone|erp|textile|paint|paints" -- core/contracts/src/quality-result.ts core/contracts/src/party-master.ts` prints nothing.

**Do (in order):** 1. Failing TC1 to TC8. 2. The contract edits. 3. `index.ts` exports. 4. TC9.

**Out of scope:** Any behaviour. Variant lookups, party roles beyond supplier. QA-T00c and QA-T00d's other parts (results, units, approval, concession). Carrying domain error codes through `platform/write` (PUR-T00 Q8).
