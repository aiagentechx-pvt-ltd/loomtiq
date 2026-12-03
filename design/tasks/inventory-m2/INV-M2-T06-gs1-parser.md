# INV-M2-T06: GS1 application-identifier parser

| Field | Value |
| --- | --- |
| Module | `core/inventory` only (`domain/`) |
| Goal | A scanned GS1 string is split into its GTIN, batch, expiry date, SSCC and serial, with each value validated, before it reaches a lookup (design §6.17, ADR-0028 D11) |
| Contract | None. INV-M2-T20 maps the result to `scanResultSchema.gs1` |
| Generator | None |
| Copy this | `domain/location-path.ts` and `tests/location-path.spec.ts` (a pure domain function with its unit spec) |
| Depends on | INV-M2-T01 accepted |
| Size | Medium: about 200 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions**
1. `parseGs1(scanned)` returns `{ gtin, batch, expiryDate, sscc, serial }` (each nullable), `null` when the string isn't GS1, or a problem naming the identifier.
2. **Identifiers:**
   - `(01)` GTIN: 14 digits with a valid check digit;
   - `(10)` batch: variable, up to 20 characters;
   - `(17)` expiry: `YYMMDD`. Day `00` means the last day of the month. The century follows the GS1 rule;
   - `(00)` SSCC: 18 digits with a check digit;
   - `(21)` serial: variable, up to 20.

   Accept both the bracketed form and the raw form with the group separator (ASCII 29) after variable fields. Name each rule as a constant (R8).
3. Other identifiers are skipped if their length is known; otherwise the parser stops with a problem naming the identifier.
4. The expiry date is a plain `YYYY-MM-DD` date (rule 4), never a `Date`.

**Files:** create `domain/gs1.ts` and `tests/gs1.spec.ts`; change `domain/index.ts` (if needed), `README.md` (glossary: GS1, application identifier).

**Acceptance criteria and tests** (`INV-M2-T06 TC<n>`, unit)
- **AC1** *Given* a bracketed GS1 string with GTIN, batch and expiry, *when* parsed, *then* all three come back.
  - **TC1** (unit) `(01)09506000134352(17)261231(10)ABC123` gives GTIN `09506000134352`, expiry `2026-12-31`, batch `ABC123`.
- **AC2** *Given* the raw form with group separators, *when* parsed, *then* the result is the same.
  - **TC2** (unit) As stated.
- **AC3** *Given* a bad check digit, or a month of 13, *when* parsed, *then* the problem names the identifier.
  - **TC3** (unit) As stated, for GTIN and SSCC.
- **AC4** *Given* expiry day `00`, *then* the last day of that month is returned.
  - **TC4** (unit) `(17)270200` gives `2027-02-28`.
- **AC5** *Given* a plain internal code (`HU-000123`), *then* the result is `null`.
  - **TC5** (unit) As stated.

**Out of scope:** lookups (INV-M2-T20); scanner set-up on devices; GS1 Digital Link URLs.
