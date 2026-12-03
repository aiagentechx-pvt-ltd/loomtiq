# INV-T30: Refusals carry their code

| Field | Value |
| --- | --- |
| Module | `core/inventory` only (application, api) |
| Goal | A posting refusal (`insufficient_stock`, `route_not_allowed`, `reversal_not_allowed` and the other `inventoryCommandErrors`) carries its code, so the HTTP filter and tests map it by code, never by English text |
| Contract | `inventoryCommandErrors` in `core/contracts/src/inventory-commands.ts` (unchanged). WRT-T05's `isUniqueViolationOn` |
| Generator | None |
| Copy this | `application/line-support.ts` `refuse` (keeps building the same `WriteError`); `api/write-error.filter.ts` `COMMAND_HTTP_STATUS` |
| Depends on | WRT-T05 merged; CO-Q7, CO-Q8 answered (defaults apply if not) |
| Size | Small: about 110 lines changed. **Stop rule: past 250, stop and tell the planner** |

**Design decisions**
1. **An inventory refusal class** in `application/line-support.ts`, named `InventoryRefusal`. It extends `WriteError` and keeps code `WRITE-001`, the same message and the same `fields` text (`<contract message> (<value>)`). It adds `readonly refusalCode`, typed as the union of `inventoryCommandErrors[*].code`. `executeCommand` rethrows the error object as-is (`platform/write/src/command.ts:70-80`), so the class reaches the filter. Callers that only know `WriteError` (purchasing's nested receipt) see no change.
2. **One function per kind (R6, no switch):**
   - `refuse(field, message, value)` stays for refusals with no contract code (not found, inactive, out of scope);
   - a new `refuseWith(error, field, value)` takes an `inventoryCommandErrors` entry and throws `InventoryRefusal`.
3. **Switch every refusal built from `inventoryCommandErrors`** to `refuseWith`:
   - `move-stock.ts` `refuseInsufficientStock`;
   - `create-stock.ts` `refuseMovementLineProblem` (route);
   - `post-placement.ts` `refusePlacementProblem` (route);
   - `post-sink.ts` (route, about line 116);
   - `post-reversal.ts` `refuseReversal`;
   - `line-support.ts` `baseQuantityOf` (`unit_not_convertible`);
   - `post-receipt.ts` and `post-opening.ts` (`not_supported_yet`);
   - any `disposition_required` refusal in `post-status-change.ts`.
4. **The filter maps by code only.** `httpWriteFailure`:
   - when the error is an `InventoryRefusal` whose `refusalCode` is one of the three 422 codes, it returns 422 with `code` = that code, `message` = the contract message and `fields` unchanged;
   - **delete `COMMAND_BY_MESSAGE`** and the prefix match;
   - every other refusal keeps today's HTTP body (CO-Q7).
5. **Reversal uses the platform helper.** Delete `violatedConstraint` from `post-reversal.ts` and use `isUniqueViolationOn(error, REVERSAL_ONCE_INDEX)`. If the concurrent-reversal test then fails because the driver reports no `constraint`, **stop and tell the planner**: never bring back message parsing.
6. Field messages that are machine tokens (`problem.problem` for `status_not_allowed`) stay as they are. That is a follow-up (README §5).

**Files:**
- Change `application/line-support.ts`, `move-stock.ts`, `create-stock.ts`, `post-placement.ts`, `post-sink.ts`, `post-status-change.ts`, `post-receipt.ts`, `post-opening.ts`, `post-reversal.ts`, `api/write-error.filter.ts`, `AGENTS.md` (the sentence on `WriteErrorFilter`: "maps by refusal code") and `README.md` (glossary: refusal code).
- Create `tests/write-error-filter.spec.ts`.
- Don't touch `core/contracts`, `platform/write`, `ui/` or the HTTP status of any other code.

**Acceptance criteria and tests** (`INV-T30 TC<n>`)
- **AC1** *Given* a posting refused for one of the three codes, *when* it reaches the filter, *then* the client sees exactly what it sees today.
  - **TC1** (integration) `movement-api.integration.spec.ts` (422, `insufficient_stock`, field `lines.0.quantity`) and `ui/http-inventory-command-api.spec.ts` pass **unchanged**.
  - **TC2** (unit) `httpWriteFailure` on an `InventoryRefusal` for each of `insufficient_stock`, `route_not_allowed` and `reversal_not_allowed` gives 422, that code, the contract message and the original fields.
- **AC2** *Given* a plain `WriteError` whose field message happens to start with a contract message, *when* mapped, *then* it is **not** renamed.
  - **TC3** (unit) Such a `WriteError` stays 400 `WRITE-001` (proves there is no message matching).
- **AC3** *Given* a refusal inside a command, *when* it is caught, *then* the code travels with it.
  - **TC4** (integration) A transfer of more than the balance rejects with an `InventoryRefusal` whose `refusalCode` is `insufficient_stock`; a second reversal of one movement has `reversal_not_allowed`; a put-away to a virtual location has `route_not_allowed`.
- **AC4** *Given* two concurrent reversals of one movement, *when* both run, *then* one succeeds and one is `reversal_not_allowed`.
  - **TC5** (integration) `reversal.integration.spec.ts` INV-T27 TC3 passes unchanged, with `violatedConstraint` gone.
- **AC5** Checks.
  - **TC6** (manual) The checks in README §3.

**Out of scope:** new error codes; HTTP mapping for other codes (CO-Q7); `FieldError` in `platform/write` (CO-Q8); the base-quantity unit in reversal (INV-T32); purchasing's codes.
