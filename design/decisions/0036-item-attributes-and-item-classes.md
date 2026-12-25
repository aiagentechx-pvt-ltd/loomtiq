# ADR-0036: Item and variant attributes from the pack, and one item class per item

|           |                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status    | **Proposed**, 25 Dec 2026. Waits for the owner and the CTO office                                                                                                                                                                                                                                                                                                                                                                           |
| Builds on | [ADR-0027](0027-item-master-in-master-data.md) (master data owns items; other modules keep copies), [ADR-0011](0011-inventory-allocation-and-stock-segregation.md) (typed attributes with history; store classes list item classes), [ADR-0024](0024-pack-format-and-loading.md) (pack topics), [ADR-0026](0026-quality-and-inspection.md) decision 4 (standards chosen by item class), [paints edition plan](../paints-edition-plan.md) §7 |
| Changes   | Extends ADR-0027 decision 1: the item gains a class code, and items and variants gain attribute values. Settles where the item class of [inventory design §6.2](../inventory-design.md#62-items-and-variants) lives                                                                                                                                                                                                                         |
| Unblocks  | Lane I of the paints edition plan, then store classes (ADR-0011 §5)                                                                                                                                                                                                                                                                                                                                                                         |

## Context

Every industry says things about an item that never change from lot to lot: a storage condition, a hazard class, a species, a fibre content. Nothing in the item master can hold them. What the code does today, checked in the repository:

- **`core/master-data` owns `item`** (code, name, base unit, base decimals, rounding rule, active) and **`item_variant`** (code, label, SKU, GTIN, active). Each row is updated in place, with a version and an audit entry.
- **Other modules keep read-only copies.** Inventory has `item_copy` and `item_variant_copy`, written by a listener in the same transaction as the master save. The listener changes a copy only when the item's version is higher (`core/inventory/infra/item-copy-repository.ts`).
- **The attribute definitions belong to inventory and reach only lots and handling units.** `appliesTo` in `core/inventory/domain/tracking-pack.ts` allows `lot` and `handling_unit`.
- **No item class exists in code.** A search of `core/` finds none. ADR-0011, ADR-0026, inventory design §6.2 and gap G12 in the [product scope](../inventory-product-scope.md) all assume one.
- **`variant_axis` from design §6.2 is not built.** A variant is a code and a label.
- **Master data declares no pack topic.** The pack check would refuse one today.

## Decision

### D1. Item and variant attribute definitions are a pack topic of master data

- The topic is `master-data/attribute-definitions`. Each definition has a code, a word key, `appliesTo` (`item`, `variant` or both), a value type, a unit code for a decimal, and the allowed values for an enumerated type.
- The value types are the five inventory already uses: text, decimal, date, boolean, enumerated. A decimal is a decimal string with its unit (rule 3).
- **Lot and handling-unit definitions stay with inventory.** Each module defines what it owns, and a tenant that buys quality without inventory still has item attributes.
- **One code has one meaning in a pack.** The two topics may not define the same code. An item attribute named `shade` beside a lot attribute named `shade` is refused by the pack check, which names both files. D5 settles a variant against its item, and nothing then has to settle an item against a lot.
- A definition states no source. Master data is entered by the tenant or its import, not measured.

### D2. Values are kept as rows that are only added

- One new table, `master_data.attribute_value`. A row belongs to exactly one item or one variant. It has the attribute code, one typed column per value type as inventory's table has, the unit, and who, when and why.
- **A change adds a row.** The current value is the newest row. A cleared value is a new row with no value. Nothing is updated or deleted.
- **Order is certain.** Each row stores the item version its save produced, and the subject, code and version are unique together. A save of attributes takes and raises the item's version as every master save does, so two people cannot both write the newest value. A variant's values use the variant's version in the same way.
- **History is never recalculated from it.** A posting does not read an item attribute back to change what it posted. A module that needs the value as it was on a date copies it when it posts.

### D3. An item has one class

- The topic `master-data/item-classes` lists each class: a code, a word key, and the attribute codes it requires.
- `item` gains one nullable column, `item_class`. Null means unclassified, and today's items stay that way.
- **One class per item, from a flat list.** A class answers "which rules apply to this item", and two classes could give two answers.
- **Required attributes are checked** when an item is created with a class, when its class changes, when a save sends attributes, and when a variant is added or made active. The save is refused and names every missing attribute.
  - An attribute for items is checked on the item, and one for variants on each active variant.
  - An attribute for both passes when the item has a value, or when the item has at least one active variant and every active variant has its own (D5).
- **A pack that adds a requirement strands nobody.** Items that lack it stay usable, and a save of the item's name or the item's own active flag still passes. The item list can show the incomplete ones.
- The pack check refuses a class that requires an attribute the pack does not define.

### D4. Other modules read through master data's front door

- Item and variant reads gain `itemClass` and `attributes`, through `core/master-data`'s `index.ts`. A list of items is one query for the items and one for their values (R23).
- **Inventory's item copy gains the class code**, through the listener that exists. Inventory needs it inside its own queries: store classes check it on every line.
- **Attributes are not copied.** No inventory query needs one yet. When one does, that task adds the one field it needs.

### D5. A variant can carry its own values

- A variant attribute holds what differs between variants of one item, such as a colour or a pack size.
- Where a code applies to both, **the variant's value wins** over its item's. A read says which of the two it returned. A variant whose value was cleared has none of its own, so the read returns the item's.
- The axis model of design §6.2 stays deferred. An attribute describes a variant. It does not create the allowed combinations.

### D6. Store classes come next, and are not decided here

ADR-0011 §5 lets a store class list the item classes it may hold. That becomes buildable once an item has a class. Until it is built, changing an item's class is an ordinary audited save. The store-class task decides what happens to stock that a class change leaves in the wrong store.

## Decisions on open questions

These are the recorded defaults. The owner and the CTO office accept or change them with this ADR.

| #   | Question                                            | Default                                                                                                                |
| --- | --------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Q1  | Who owns the definitions                            | Master data, which owns items (D1). The alternative is to widen inventory's topic                                      |
| Q2  | Update a value in place, or add a row               | Add a row (D2), as ADR-0011 §4 does for lots                                                                           |
| Q3  | Several classes for one item, or a tree of classes  | One class, flat (D3)                                                                                                   |
| Q4  | Is shelf life an item attribute?                    | No. ADR-0038 keeps it on inventory's tracking policy, so one fact has one home and that ADR does not wait for this one |
| Q5  | May a tenant define its own attributes or classes?  | Not yet. They come from the pack, so core rules and labels can rely on them                                            |
| Q6  | A pack removes an attribute or a class still in use | A major pack version (ADR-0024 decision 6). Stored values stay readable by code; new saves refuse the code             |

## Consequences

- **`core/master-data`:** one new table, `attribute_value`, with `tenant_id`, forced row-level security and a place in the two-tenant isolation suite (rule 1). One new nullable column, `item.item_class`. Two pack topics with their schemas. The save commands learn both. No item screen, route or import exists yet: items are written by the demo seed only. Lane I builds those with these fields.
- **`core/inventory`:** one nullable column on `item_copy`, and one more field in the listener.
- **Contracts:** the item and variant read shapes gain `itemClass` and `attributes`. The save commands gain optional fields, so an older client keeps working.
- **Pack check:** it learns the module `master-data` with its two topics and the check between them (D3). It also refuses a code that both `master-data/attribute-definitions` and `inventory/attribute-definitions` define (D1).
- **Migration order:** master data's migration first, then inventory's. Each module's queue takes one schema change at a time. Both only add, and no row is rewritten.
- **Apparel behaves as today.** Its pack lists no class and no item attribute until someone adds them.
- **Risk:** a class change does not move stock. Until store classes exist nothing checks where a newly classed item lies.

### Tested against the industries

| Industry                   | What the decisions give                                                                                                                                                                                                                                                             | What stays open                                                                      |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Paints                     | D1, D2: UN number, hazard class and packing group on the item. D3: a flammable class that requires them. D4: inventory knows the class. D5: litres per can and colour on the variant. D6: a flammable store next                                                                    | Tables of which classes may share a store. Shelf life is ADR-0038's                  |
| Pharma                     | D1, D2: storage condition, controlled-drug schedule, dosage form, prescription-only, each with its history. D3: a controlled class that requires the schedule. D4, D6: a secure store next. D5: pack size. Each strength is its own item, because its shelf life differs (ADR-0038) | Holding a whole lot (G14); signatures (G19)                                          |
| Aqua processing            | D1, D2: species and catch method. D3: chilled and frozen classes. D4, D6: a cold store next. D5: product form and size grade                                                                                                                                                        | Catch area is a fact of the lot, so it stays with inventory's topic                  |
| Food                       | D1, D2: allergens as one yes-or-no attribute each, because an attribute holds one value. D3, D4, D6: a class per temperature zone. D5: pack size                                                                                                                                    | A list-valued attribute, if fourteen yes-or-no fields prove clumsy                   |
| Apparel                    | D1, D2: fibre content, country of origin. D3: optional; none today. D4: the copied class is null. D5: colour and size. D6: fabric and trims stores later                                                                                                                            | The colour and size grid (axes)                                                      |
| E-commerce and dark stores | D1, D2: temperature zone, age restriction. D3, D4, D6: a class per zone. D5: one variant per article                                                                                                                                                                                | Availability per channel (G6) and pack tiers (G17) are core gaps this does not touch |
| Pharmacy chain             | D1, D2: prescription-only, storage condition. D3, D4, D6: a controlled class. D5: pack size                                                                                                                                                                                         | Permissions per store (G5) and pack tiers (G17)                                      |

### Not in this change

- **Variant axes** and the entry grid of design §6.2.
- **G12 beyond required attributes per class:** a tracking policy per class, and decision tables that pick by item class.
- **G17:** pack tiers of an item, and a GTIN for each.
- Rules that read an attribute, such as refusing a sale by age.
- Tables of which classes may share a place.

## Alternatives considered

| Option                                                | Why not                                                                                                                              |
| ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Attributes as JSON on the item                        | JSON numbers become floats in JavaScript, and a range query needs a typed column. ADR-0011 rejected it for lots for the same reasons |
| Attributes on lots only                               | The hazard class would be typed again on every receipt, and could differ between two lots of one item                                |
| The item class as free text                           | Two spellings make two classes, and a store rule would miss one of them                                                              |
| Widen inventory's attribute topic                     | A tenant with quality and no inventory would have no item attributes, and master data would depend on inventory's schema             |
| Update the value in place and rely on the audit trail | A past value would need a search through audit entries, and the lot attributes already keep rows                                     |
| Copy every attribute into inventory                   | Each item save would write rows nobody reads (D4)                                                                                    |
