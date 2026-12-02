# INV-T24: Scrap, general issue, ship, and adjustment

| Field | Value |
| --- | --- |
| Module | `core/inventory` only |
| Goal | Stock leaves a physical place to a virtual sink (scrap, consumption by a cost centre, the customer), and a count correction moves stock between a place and the `adjustment` location in either direction |
| Contract | INV-T21 merged: `scrapCommandSchema`, `generalIssueCommandSchema`, `shipCommandSchema`, and the existing `adjustCommandSchema` with signed lines |
| Generator | None. No schema change |
| Copy this | `application/move-stock.ts` (INV-T23); `ensureVirtualLocation` in `infra/location-repository.ts` (as `post-receipt.ts` uses it for the supplier) |
| Depends on | INV-T23 |
| Size | Medium: about 380 lines. **Stop rule: past 560, stop and tell the planner** |

**Design decisions**
1. **One shape.** Each line names an existing stock key. The other end is the branch's single virtual location of the type's sink:
   - `scrap` → `scrap`
   - `issue_general` → `consumption`
   - `ship` → `customer`
   - `adjustment` → `adjustment`

   It's found or made with `ensureVirtualLocation`. One posting function, `postSinkMovement(session, ports, { type, command })`, lives in `application/post-sink.ts`; the factories live in `application/sink-stock.ts`.
2. **Adjustment has two directions** in one command:
   - a **negative** line takes stock from the key to `adjustment`;
   - a **positive** line adds stock from `adjustment` to the key's dimensions.

   Both name an existing key, so both fit this shape. The posted line quantity is always positive, and the direction is read from `from` and `to` (inventory design §6.3). The reason is stored on the movement.
3. **The sink key.** The virtual side's stock key has the real key's dimensions with the virtual location. The sink's balance is never decreased or checked: a virtual location holds no stock. Follow how the receipt treats the supplier key.
4. **Ship** stores its source document. **Scrap** and **general issue** store their reason code. Each type's rules come from `checkMovementLine`: ship and general issue refuse held stock, and scrap accepts any status.
5. **Result:** `movementResultSchema`.

**Files:**
- Create `application/post-sink.ts`, `application/sink-stock.ts` and `tests/integration/sink.integration.spec.ts`.
- Change `index.ts`, `README.md` (glossary: sink, adjustment direction; troubleshooting: "ship refused for held stock", "a count correction added stock") and `AGENTS.md`.

**Acceptance criteria and tests** (`INV-T24 TC<n>`, integration)
- **TC1** Scrap of 3 pcs of `damaged` stock moves them to the branch's scrap location. Stock-on-hand drops by 3, and the ledger row names the reason.
- **TC2** General issue of 1.25 kg available stock goes to consumption, with its reason. Issuing `blocked` stock is refused.
- **TC3** Ship requires the source document and stores it. Shipping `quality_hold` stock is refused, naming the line.
- **TC4** Adjustment with one line of −2 and one of +5 on two keys gives one movement with two lines, in the right directions, and the balances change by −2 and +5.
- **TC5** A negative adjustment larger than the balance is `insufficient_stock`, and nothing is stored.
- **TC6** A second scrap in the same branch reuses the scrap location (no second virtual location of a type).
- **TC7** The branch test and the replay test ([README §3](README.md#3-rules-for-every-task)).
- **TC8** (manual) The checks in README §3.

**Out of scope:** HTTP. Approval of adjustments by value (M3 counting). Valuation. Customer or cost-centre references beyond the source document and reason.
