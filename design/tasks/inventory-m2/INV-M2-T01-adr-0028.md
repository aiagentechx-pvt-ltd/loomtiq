# INV-M2-T01: ADR-0028 draft: inventory tracking details for M2

| Field | Value |
| --- | --- |
| Module | `design/decisions` only |
| Goal | The owner and the CTO office decide the tracking details the accepted design leaves open or that conflict with ADR-0024, before any schema is written |
| Contract | None |
| Generator | None |
| Copy this | `design/decisions/0024-pack-format-and-loading.md` (shape: Context, Decision, Consequences, Alternatives); `0011-inventory-allocation-and-stock-segregation.md` for how a model change names the design sections it amends |
| Depends on | Nothing |
| Size | Small: about 150 lines of prose. **Stop rule: past 250, stop and tell the planner** |

> **Done on 3 Dec 2026, and then revised.** The ADR is written: [0028](../../decisions/0028-inventory-tracking-m2.md). The product owner revised D3, D4, D6, D7, D8, D11 and D12 the same day after research across the industries in the [inventory product scope](../../inventory-product-scope.md), and D3, D9, D10 and D11 again when the owner added seven industries. **Read the ADR, not the table below,** which is the first draft kept for the record.

**What the ADR decides.** Each decision lists its options and the planner's recommendation. The owner picks one.

| # | Decision | Recommended | Alternative |
| --- | --- | --- | --- |
| D1 | Where attribute definitions and handling-unit types live | Pack topics `inventory/attribute-definitions.json` and `inventory/handling-unit-types.json`, given to inventory through a port (ADR-0024). Attribute rows store `attribute_code` text and its value type. Amends design §9, which drops the `attribute_definition` and `hu_type` tables for pack version 0 | Tables loaded from packs, as §9 says: needs per-tenant pack storage, which ADR-0024 rejects |
| D2 | Attribute value storage | One append-only `attribute_value` table for lots and handling units (§6.7 "the same typed attribute table"), with exactly one of `lot_id` and `handling_unit_id`; typed columns `value_text`, `value_decimal NUMERIC(20,6)`, `value_unit`, `value_date`, `value_bool`; plus source and reason. The current value is the latest per subject, code and source; the measured value wins over the supplier's (ADR-0011 §4) | Two tables (`lot_attribute`, `hu_attribute`) as §9 lists |
| D3 | Lot | Tenant-owned; belongs to one item; code unique per tenant, item and supplier party (NULLS NOT DISTINCT); fields: supplier party (checked id), supplier lot code, manufacture, expiry and retest dates (`date`). No lot status in M2: quality uses the stock status | Branch-owned lots |
| D4 | Handling unit | Tenant-owned; code unique per tenant; `type_key` from the pack; `parent_handling_unit_id`. **No stored state in M2.** "Empty" is read from its contents. Amends the open, closed and consumed states in §6.7 | Store a state and update it in every posting |
| D5 | A handling unit never splits across places | Placement commands (put-away, transfer, issue to and return from production) refuse a stock key that has a handling unit, with `handling_unit_move_required`. Use "move handling units", or unpack first. Sinks (consumption, ship, scrap, adjustment) and status change may take from a handling-unit key where it is | Allow partial moves that drop the handling unit on the to key |
| D6 | Nesting | Set by a nest command: an audited update of the handling unit, not a movement. Both must be in the same place, depth at most `nestingDepthMax` (3), no cycles. Moving a handling unit moves the contents of every handling unit nested in it, in one movement of at most `linesMax` lines | Nesting as a movement |
| D7 | Pack and unpack | Register `pack` and `unpack` (§6.11): same place, same status, the handling unit changes | Pack as a transfer |
| D8 | Genealogy | Line-to-line links: a consumed line to a produced line, in a branch-owned append-only `genealogy_link`. The keys on the lines give lot, handling unit and serial, so roll → bundle → garment can be traced. A produced line's `madeFrom` lists consumed line numbers; if left out, every consumed line of the report. No quantity on the link (the lines carry quantities). Amends `lot_link` in §6.5 and §9 | `lot_link` as designed: lot to lot only. The roll-to-bundle trace is lost, because one dye lot spans many rolls |
| D9 | Tracking policy version 1 | Flags on the policy row: `lot_tracked`, `expiry_required` (only with a lot), `handling_unit_tracked`, `serial_tracked`. A change that would strand stock is refused (§6.1). "Versioned" means the row version plus the audit; there is no effective dating in M2. Pack templates are a screen convenience later | Templates from the pack, stored as a key |
| D10 | Serials | As in §6.6. A serial-tracked inbound line has quantity 1 and one `serialNumber`. `serial.current_stock_key_id` is updated in the posting transaction | — |
| D11 | Scanning | The GS1 application-identifier parser is a pure function in `core/inventory/domain` (no new platform package). The resolver is an inventory read, scoped by row-level security. GTIN comes from `item_variant_copy.gtin` (`item_copy` has no GTIN) | A new `platform/barcode` package (needs the generator and a new project) |
| D12 | Not in M2 | Lot-tier and catch-weight conversion; leased ranges; server-side handling-unit numbering; lot status; store classes | — |

**Files:**
- Create `design/decisions/0028-inventory-tracking-m2.md` with status "Proposed".
- Change `design/README.md` (the ADR list).
- **Don't** edit `design/inventory-design.md`. The planner updates it once the ADR is accepted.

**Acceptance criteria and tests**
- **AC1** *Given* the ADR, *when* the owner reads it, *then* every decision D1–D12 names the design section it amends, its options and the recommendation.
  - **TC1** (manual) The tech lead checks each decision against §6.5, §6.6, §6.7, §6.17, §9 and ADR-0024.
- **AC2** *Given* the ADR is accepted, *when* the planner checks INV-M2-T02 to INV-M2-T20, *then* each task matches the chosen options.
  - **TC2** (manual) The planner updates any task whose decision changed before it becomes an issue.

**Out of scope:** any code; editing inventory-design.md; ADR-0002 and ADR-0024 themselves.
