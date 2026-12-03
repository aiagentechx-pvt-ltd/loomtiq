# INV-M2-T20: Barcode resolver query

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | Any scanned string becomes typed references (variant, lot, serial, handling unit, location) within the caller's tenant, so a floor screen knows what was scanned (design §6.17) |
| Contract | INV-M2-T04 `scanQuerySchema`, `scanResultSchema` |
| Generator | None |
| Copy this | `application/read-locations.ts` (a read in scope); INV-M2-T06 `parseGs1` |
| Depends on | INV-M2-T06, INV-M2-T10, INV-M2-T04; **M2-Q10 answered** |
| Size | Medium: about 240 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions** (ADR-0028 D11)
1. **GS1 first.** If `parseGs1` reads it:
   - GTIN → `item_variant_copy.gtin`;
   - batch → a lot of the matched item with that code (several suppliers can give several lots);
   - SSCC → a handling-unit code;
   - serial → `serial` (after INV-M2-T17; before that, skipped).
2. **Otherwise** the raw string is matched against handling-unit code, lot code, serial number and location `path` (case-insensitive, in the caller's branches). One lookup per kind, run in one round trip if the builder allows it; at most five statements (R23).
3. **No match** returns an empty `references`, not an error. A malformed GS1 string is WRITE-001 on `scanned`, naming the identifier.
4. Codes from clients' earlier systems are out of scope (design §6.17: a pluggable mapping, later).

**Files:** create `application/read-scan.ts`, `infra/scan-queries.ts` and `tests/integration/scan.integration.spec.ts`; change `index.ts`, `README.md` (glossary: scan, resolver; troubleshooting: "a scan finds nothing") and `AGENTS.md`.

**Acceptance criteria and tests** (`INV-M2-T20 TC<n>`, integration)
- **AC1** *Given* a variant with GTIN G and lot `B1`, *when* `(01)G(10)B1(17)…` is scanned, *then* the references are the variant and the lot, and `gs1` holds the parsed fields.
  - **TC1** (integration) As stated.
- **AC2** *Given* a handling unit `HU-7`, *when* `HU-7` is scanned, *then* one handling-unit reference.
  - **TC2** (integration) As stated.
- **AC3** *Given* a location path `WH1/A/01`, *when* `wh1/a/01` is scanned, *then* one location reference.
  - **TC3** (integration) As stated.
- **AC4** *Given* another tenant's handling unit code, *then* no references (design §13.1, tampering).
  - **TC4** (integration) As stated.
- **AC5** *Given* a GTIN with a bad check digit, *then* WRITE-001 on `scanned`.
  - **TC5** (integration) As stated.
- **AC6** Checks
  - **TC6** (manual) M1 README §3 checks.

**Out of scope:** device scanner set-up; mapping external codes; HTTP (INV-M2-T21).
