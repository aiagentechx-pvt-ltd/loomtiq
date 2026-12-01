# PUR-T06: Purchasing HTTP client for the inbound board and the receiving screen

| Field | Value |
| --- | --- |
| Module | `core/purchasing/ui/` only |
| Goal | The inbound board and the receiving screen can talk to the real routes instead of the memory API |
| Contract | The port of PUR-T01b (`PurchasingReadApi` and the receiving methods), the merged read schemas, `purchasingReadPaths`, `purchasingCommandPaths`, `purchasingCommandErrors` |
| Generator | None |
| Copy this | `core/org/ui/http-branch-api.ts` (client, failure reading); QA-T01b's `ui/http-quality-api.ts` |
| Depends on | PUR-T01b merged, PUR-T05 merged (paths), DEMO-C1 |
| Size | Small to medium: about 210 lines of source (stop at 300) |

**Design decisions**
1. `httpPurchasingApi(fetchImpl = fetch)` implements the port: `inboundBoard`, `expectedReceipt`, `purchaseOrder`, `goodsReceipt`, `saveGoodsReceiptDraft`, `confirmGoodsReceipt`, `discardGoodsReceiptDraft`.
2. Reads parse the contract schemas and throw a plain `Error` on a non-2xx. Commands return `{ ok: true, data }` or `{ ok: false, failure }`, where a failure keeps the server's `code`, message and field errors (so the screen can show `approval_required` and `same_person_approval`).
3. Paths come from the contract constants; ids are encoded; queries skip undefined values.

**Files:** Create `ui/http-purchasing-api.ts`, `ui/http-purchasing-api.spec.ts`. Change `ui/index.ts`, `README.md` (glossary line). Don't touch the screens.

**Acceptance criteria and tests** (`PUR-T06 TC<n>`)
- **AC1** *Given* a fake `fetch`, *when* a read is called, *then* the path and the parse are right.
  - **TC1** (unit) Each of the four reads calls its contract path (id encoded, filters encoded) and returns parsed data; a non-2xx and a body that fails the schema reject.
- **AC2** *Given* a command, *when* the server refuses it, *then* the failure is structured.
  - **TC2** (unit) Save, confirm and discard post the right body to the right path; a 409 or 422 with a code and field errors returns `{ ok: false }` with them; a network error rejects.
- **AC3** *Given* the port, *when* the client is typed against it, *then* it fits.
  - **TC3** (unit) A type-level check (assign `httpPurchasingApi()` to the port type) compiles.
- **AC4** Checks.
  - **TC4** (manual) `pnpm exec nx run core-purchasing-ui:lint` and `:typecheck` (check its target names), the purchasing word check, `node tools/readability/check-baselines.mjs`, `pnpm readability:knip-jscpd`.

**Do:** 1. Failing TC1 to TC3. 2. The client. 3. TC4.

**Out of scope:** The screens, the memory API, registering routes (HOST-3).
