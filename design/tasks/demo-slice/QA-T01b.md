# QA-T01b: The disposition screen (request summary, release or reject) and the quality HTTP client

Replaces the drafted QA-T01b (lot result and disposition). The full screen stays for later.

| Field | Value |
| --- | --- |
| Module | `core/quality/ui/` only. Allowed paths outside: the `quality.*` block in `platform/ui/src/i18n/en.ts`, and `products/loomtiq/apps/web/src/modules/quality/disposition.spec.tsx` (new) |
| Goal | The inspector opens a request from the worklist, sees what is being inspected, and releases or rejects the lot. The screen is built against an in-memory API and an HTTP client for the real routes |
| Contract | DEMO-C1: `decideDispositionSchema`, `dispositionResultSchema`, `dispositionActions`, `qualityDecisionErrors`, `qualityCommandPaths`, `qualityReadPaths`; QA-T00's `WorklistRow`. Don't change them |
| Generator | None |
| Copy this | `core/quality/ui/` files (QA-T01: port, memory API, sample, worklist); `core/inventory/ui/stock-detail.tsx` for a detail with sections; `core/org/ui/branch-form.tsx` for a small form; `core/org/ui/http-branch-api.ts` for the client |
| Depends on | DEMO-C1, QA-T01 (on `main`) |
| Size | Medium: about 380 lines of source (stop at 450) |

**What the screen does**
- **Props only:** `DispositionScreen({ api, requestId, canDecide, onDecided })`. `canDecide` is the user's `quality.disposition.save` right.
- **Summary:** request number, item, supplier, lot (code and quantity as text, with unit), state chip, due date dash. Loading, failed and not-found states.
- **Decision:** two buttons, **Release** (primary) and **Reject**. Reject opens a reason field (required; the contract message when empty). Success shows "Released" or "Rejected", and calls `onDecided`. A structured error shows its message near the buttons, including `request_not_ready`. If the request is already decided, the buttons are not offered and the screen says so.
- **Quantities** are decimal strings with the unit, shown as received. Never `Number()`.

**The memory API** `MemoryQualityApi({ sample })` extends the worklist's: `request(requestId)` and `decide(command)`: a `ready` request becomes `decided`; a second decision is `request_not_ready`; a replay of one command id returns the stored result; a stale `expectedRequestVersion` fails like `WRITE-003`.

**The HTTP client** `httpQualityApi(fetchImpl = fetch): QualityApi`: `worklist(query)`, `request(id)`, `decide(command)`, using the contract paths, parsing replies with the contract schemas, returning a structured failure (code, message) for a refused command and throwing for a failed read.

**Files:** Create `ui/disposition-screen.tsx` (+ `decision-form.tsx`, `request-summary.tsx` if a file nears limits), `ui/memory-quality-api.ts` (or extend the existing memory file), `ui/http-quality-api.ts`, `ui/quality-decision-sample.ts`, `ui/http-quality-api.spec.ts`. Change `ui/quality-read-api.ts` (the new methods; a second port for the command if the port passes ten methods), `ui/index.ts`, `platform/ui/src/i18n/en.ts` (the same `quality.*` block), `core/quality/README.md` (glossary: disposition, release, reject). Test: `disposition.spec.tsx`.

**Acceptance criteria and tests** (`QA-T01b TC<n>`)
- **AC1** *Given* a ready request, *when* the screen opens, *then* it shows the summary.
  - **TC1** (spec) Number, item, supplier, lot code and quantity with unit (`12.500 KG` style) appear; loading, an API that throws (error state) and an unknown id (not found) each show.
- **AC2** *Given* a ready request, *when* it is released, *then* it is decided.
  - **TC2** (spec) Release shows "Released", calls `onDecided` once, and a second press does not decide twice.
- **AC3** *Given* a reject, *when* no reason is given, *then* it is refused.
  - **TC3** (spec) Reject with an empty reason shows the contract message and decides nothing; with a reason it shows "Rejected".
  - **TC4** (spec) An already decided request offers no buttons; a user without `canDecide` sees no buttons.
  - **TC5** (spec) A `request_not_ready` error from the API shows its message.
- **AC4** *Given* the HTTP client, *when* it is called, *then* it uses the contract paths.
  - **TC6** (unit) With a fake `fetch`: each method calls the right path, parses the reply, and a refused decision returns its code and message; a body that fails the schema rejects.
- **AC5** *Given* the screen, *when* it is checked for accessibility, *then* it is clean.
  - **TC7** (spec) `axe.run` finds no violations in the light and dark scheme with the reject form open.
- **AC6** Checks.
  - **TC8** (manual) `pnpm exec nx run core-quality-ui:lint` and `:typecheck` (check its target names), `pnpm exec nx run loomtiq-web:test -- disposition.spec.tsx`, the quality word check (`-- core/quality`), `node tools/readability/check-baselines.mjs`, `pnpm readability:knip-jscpd`.

**Do (in order):** 1. Confirm DEMO-C1 is merged. 2. Failing specs TC1 to TC7. 3. The memory API, screen, client. 4. TC8, README.

**Out of scope:** Results, scores, units table, hold, rework, concession, approvals, the worklist (exists), registering routes (HOST-3).
