# ADR-0034: Place zones and capacity: a zone refuses the wrong stock, capacity only steers

|           |                                                                                                                                                                                                                                                                                                                                        |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status    | **Accepted by the owner and the CTO office, 21 Dec 2026**: D1 to D8 as written, and the default for every question in "Decisions on open questions"                                                                                                                                                                                    |
| Builds on | [ADR-0004](0004-inventory-core.md), [ADR-0011](0011-inventory-allocation-and-stock-segregation.md) (store classes, stock statuses), [ADR-0024](0024-pack-format-and-loading.md) (packs), [ADR-0028](0028-inventory-tracking-m2.md) (D5 a unit never splits across places), [ADR-0029](0029-stock-count-with-freeze.md) (frozen places) |
| Changes   | Refines [inventory design §6.8](../inventory-design.md#68-locations): capacity becomes one integer column in Phase 1, not a set of typed attributes                                                                                                                                                                                    |
| Unblocks  | The rack tasks: the contract, the pack topic, the place rule table, the refusal, the put-away suggestion and their screens                                                                                                                                                                                                             |

## Context

Held stock must stay out of the general rack, and a storekeeper needs to be told which bin to use. What the code does today, checked in the repository:

- Put-away goes from `receiving`, `quality` or `staging` to any `storage` or `staging` place, with any stock status (`core/inventory/domain/movement-type.ts`). Nothing keeps held or damaged stock out of the general rack.
- A place has a location type, not a zone. The store class of ADR-0011 limits a warehouse by item class, not a bin by stock status.
- The rack read says whether a place is `in_use` or `empty`. Overfilled places are invisible.
- A frozen place (ADR-0029) refuses movements, so a suggestion must not offer one.
- **A posting never locks a place row.** `core/inventory/AGENTS.md` fixes the lock order for stock counts: a count opens with `FOR UPDATE` on its place rows, and "never lock a place row on the posting path". A hard capacity limit under concurrency needs that lock, so it cannot be built without changing the rule.
- Inventory design §6.8 already says capacity checks are "a put-away rule, not a hard database constraint".

## Decision

### D1. A zone is a key from a pack topic

The pack topic `place-zones` lists, for each zone, its key, a word key and the stock statuses it may hold. Core owns the topic's schema; each industry pack lists its own zones, for example one that takes `available` stock and one that takes `quality_hold`, `blocked` and `damaged` stock (rule 8).

### D2. A place can carry one rule row

A rule row holds the tenant, the branch, the place, an optional zone key, an optional capacity and a version. A place with no rule of its own takes the rule of its nearest ancestor, found by path. A place with no rule anywhere is **unrestricted**, so existing data keeps working. The setup screen lists the places with no zone. A branch-wide switch that requires a zone is a later decision.

### D3. A zone mismatch is a hard refusal

- Put-away and transfer, including their whole-unit versions, refuse stock the target place's zone does not take: `place_zone_mismatch`, naming the place, the zone and the status.
- The check needs no lock, so it fits the posting path.
- A handling unit whose tree holds several statuses needs a zone that takes every one of them, and is refused otherwise.
- It is **not** enforced at receipt, status change or issue.

### D4. Capacity is a soft limit

- Capacity is a count of outermost handling units per place. A loose stock line counts as one.
- It steers the suggestion and the scan-time warning, and the rack read shows "over capacity". Posting does not refuse it.
- Two devices can both fill the last slot, so a place can end one over. The rack read shows it.
- **A hard limit needs its own ADR on lock order and needs separate approval.** It is not part of this decision.
- Weight and volume capacity come later, as extra columns.

### D5. The suggestion is simple in Phase 1

For each unit, the suggestion is the first active leaf `storage` place, in path order, that:

- has a zone that takes every status in the unit's tree,
- has room under its capacity, and
- is not frozen by a count.

Places already suggested to earlier units of the same page count against their room. Lot adjacency, first-in-first-out, movement-frequency classes and travel distance are later.

### D6. Rules are read once and matched in memory

A command or a read loads the branch's rule rows with their place paths in one statement (a branch holds at most 2,000), and matches the nearest ancestor by path prefix in memory. No recursive SQL and no raw SQL (rule 5).

### D7. A release inside a quarantine place keeps the place

A status change keeps the place, so released stock stays in the quarantine zone until it is put away from there. This is not enforced and is stated in the module README.

### D8. The rule row belongs to inventory

Inventory owns the table, the save command, the refusal and the suggestion read. A place's zone and capacity are inventory facts about its own places, so no new module is needed.

## Decisions on open questions

The owner and the CTO office accepted every default below on 21 Dec 2026.

| #   | Question                           | Default                                                                                                               |
| --- | ---------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Q1  | Designs for the zones setup screen | The base admin pattern, with the tech lead's explicit yes. No mockup is invented                                      |
| Q2  | Capacity unit                      | Outermost handling units per place; a loose line counts one. Weight later (D4)                                        |
| Q3  | A place with no zone anywhere      | Unrestricted (D2)                                                                                                     |
| Q4  | Suggestion rule for Phase 1        | The first free place by path order in a zone that takes the status (D5). Same-lot and near-dispatch reasons are later |
| Q5  | A list of ids in a read            | Follow the existing read queries. If none exists, a repeated query parameter                                          |

The offline work on the handheld needs amendments to [ADR-0005](0005-native-expo-field-app.md), [ADR-0008](0008-idempotent-commands.md) and [ADR-0023](0023-shared-device-sign-in.md). **Those need separate approval and are not decided here.**

## Consequences

- **Schema:** one new table in `core/inventory`, `place_rule`, with `tenant_id`, forced row-level security and a place in the two-tenant isolation suite (rule 1). It changes inventory's schema, so it waits its turn in the inventory migration order.
- **Pack:** a new topic `place-zones`, its schema in core and data in each industry pack. The pack check learns the topic.
- **Behaviour:** put-away and transfer gain one refusal, `place_zone_mismatch`, with a catalogue message on web and mobile. A place with no rule behaves as today.
- **Screens:** a zones and capacity setup screen, a "suggested bin" on web put-away and a scan-time check on the handheld.
- No raw SQL, no new dependency, no lock on a place row on the posting path.
- **Risk:** capacity can be exceeded by one when two devices fill the last slot together (D4).
- **Not in this change:** a hard capacity limit, weight and volume capacity, slot ranking beyond D5, the offline work.

## Alternatives considered

| Option                                         | Why not                                                                                                  |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| A hard capacity limit at posting               | Needs a lock on the place row, which the stock-count lock order forbids                                  |
| A zone as a new location type                  | The location type list is fixed in core, and a zone differs per industry and per client                  |
| Capacity as typed attributes on the place      | A set of attributes for one integer in Phase 1 (inventory design §6.8 refined)                           |
| Refuse at receipt, status change and issue too | A receipt lands in `receiving`, not in the rack. A status change and an issue do not choose a rack place |
