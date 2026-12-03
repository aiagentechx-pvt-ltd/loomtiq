# INV-M2-T12: Record a measured attribute

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | A person records a measured value (the shade band after segregation, a roll's measured width) on a lot or handling unit. It adds history, never overwrites it (ADR-0011 §4) |
| Contract | INV-M2-T02 `recordAttributesCommandSchema`, `recordAttributesResultSchema` |
| Generator | None |
| Copy this | `application/set-inspection-required.ts` (a command that is not a movement); INV-M2-T09's attribute check |
| Depends on | INV-M2-T11 |
| Size | Small: about 160 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions**
1. **`recordAttributesCommand`**:
   - new permission `inventory.attribute.save` in `domain/permissions.ts`;
   - checks that the target exists (else "not found" on `target.id`);
   - `checkAttributeValues` against the target kind;
   - `appendAttributeValues` with `reason_code`;
   - one audited row.
2. **A quantity change after measuring** (relaxation shrinks a roll) is an adjustment, not this command (ADR-0011 §4). Say so in the README.

**Files:** create `application/record-attributes.ts` and `tests/integration/record-attributes.integration.spec.ts`; change `domain/permissions.ts`, `tests/permissions.spec.ts`, `index.ts`, `README.md` (glossary: measured attribute) and `AGENTS.md`.

**Acceptance criteria and tests** (`INV-M2-T12 TC<n>`)
- **AC1** *Given* a handling unit with a supplier width, *when* a measured width is recorded, *then* both rows exist and the current value is the measured one.
  - **TC1** (integration) As stated.
- **AC2** *Given* an undefined code or an unknown target, *then* it is refused, naming the field.
  - **TC2** (integration) As stated.
- **AC3** *Given* the permission list, *then* `inventory.attribute.save` is in `permissions`.
  - **TC3** (unit) As stated.
- **AC4** Replay test; another tenant's lot is "not found".
  - **TC4** (integration) As stated.
- **AC5** Checks
  - **TC5** (manual) M1 README §3 checks.

**Out of scope:** HTTP (INV-M2-T21); screens; quantity corrections.
