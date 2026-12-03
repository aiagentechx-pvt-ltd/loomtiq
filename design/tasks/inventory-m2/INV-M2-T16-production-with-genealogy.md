# INV-M2-T16: Production report with lots, handling units and genealogy

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | A production report's output can carry a new lot and a new handling unit (cut bundles, a paint batch in drums), and the report records which consumed lines made each output line |
| Contract | INV-M2-T02 `producedLineSchema` (`lot`, `handlingUnit`, `madeFrom`), `productionReportCommandSchema` |
| Generator | None |
| Copy this | `application/post-production.ts` (INV-T26); INV-M2-T09 and INV-M2-T11's inbound tracking step |
| Depends on | INV-M2-T15 |
| Size | Medium: about 300 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions**
1. **Remove INV-M2-T02b's refusal** of lot, handling unit and `madeFrom` on produced lines. Serial stays refused until INV-M2-T17.
2. **Produced lines** run the same inbound tracking step as receipt (policy, definitions, lot, unit), with field names `produced.<n>…`.
3. **Consumed lines** may be keys with a lot or handling unit (WIP). The sink shape is unchanged.
4. **Links:**
   - after `storeMoveLedger`, one link per pair (consumed line, produced line) from `madeFrom`; left out = every consumed line;
   - written with `insertGenealogyLinks` in the same transaction (design §8 step 7);
   - a report with no consumed lines writes none.
5. **Result** is unchanged (`productionResultSchema`).

**Files:** change `application/post-production.ts` (split out `application/production-genealogy.ts` if the file passes about 400 lines), `README.md` (replace "genealogy arrives in M2"; glossary: genealogy) and `AGENTS.md`; create `tests/integration/production-genealogy.integration.spec.ts`.

**Acceptance criteria and tests** (`INV-M2-T16 TC<n>`, integration)
- **AC1** *Given* two roll units in WIP, *when* a report consumes part of each and produces three bundle units of cut panels, with `madeFrom` naming only roll 1 for bundle 1, *then* three new units and keys are stored, and the links are bundle 1 ← roll 1, and bundles 2 and 3 ← rolls 1 and 2.
  - **TC1** (integration) As stated, using neutral codes.
- **AC2** *Given* `madeFrom` left out, *then* every produced line links to every consumed line.
  - **TC2** (integration) As stated.
- **AC3** *Given* an output lot of a lot-tracked item with expiry required and no expiry, *then* `expiry_required` at `produced.0.lot`, and nothing (not even consumption) is stored.
  - **TC3** (integration) As stated.
- **AC4** *Given* INV-T26's tests, *then* they pass unchanged.
  - **TC4** (integration) As stated.
- **AC5** Branch test and replay test (the replay makes no second links).
  - **TC5** (integration) As in M1 README §3.
- **AC6** Checks
  - **TC6** (manual) M1 README §3 checks.

**Out of scope:** trace queries (INV-M2-T19); quantities on links; backflush; subcontracting.
