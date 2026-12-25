# master-data

Tier `core`. Postgres schema `master_data.*`. Nx tags: `product:loomtiq`, `module:master-data`, `type:domain`, `type:application`, `type:infra`, `type:api`.

Other modules import only `index.ts` (`@loomtiq/master-data`). The module registers `view`, `save` and `edit` for the `organisation`, `company`, `branch` and `item` screens, in the `master` group (for example `master-data.organisation.view` and `master-data.item.edit`). `GET /v1/master-data` requires view. The item routes (`/v1/master-data/items`, their variants, and `/v1/master-data/item-definitions`) exist only when the host mounts `MasterDataModule.register(deps)`; `infra/item-list-queries.ts` repeats the rule of `missingRequired` as a condition for the incomplete filter, so change both together. The organisation screen and its write route live in `@loomtiq/org`.

Party create goes through `createParty` (corporate, `master-data.party.save`). Item create and update go through `createItem` and `updateItem`; variants through `createItemVariant` and `updateItemVariant` (`executeWrite`). Modules fill a late copy with `readItemFeed` / `readItemVariantFeed` (corporate + `master-data.item.view`). The host wires `isActiveUnit` and registers each module's `ItemChangeListener` on one `ItemChangeListeners` instance. A save may carry attribute values: `application/item-attributes.ts` checks them against the pack's definitions, which the host passes as `definitions`, and adds one row per value at the version the save produced. The audit entry lists a value as `attribute_<code>` and its reason as `reason_for_<code>`. Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

Other modules find parties, items and variants by id (`readPartiesByIds`, `readItemsByIds`, `readVariantsByIds`) and parties and items by code (`readPartiesByCodes`, `readItemsByCodes`). `readItemDetails` and `readVariantDetails` find items, and the variants of items, by item id with their current attribute values, in two queries; each other lookup is one query. In all of them unknown values are left out and more than 200 are refused. Codes match ignoring case.

The item screens are in `ui/` (`@loomtiq/master-data/ui`): `ItemList`, `ItemListActions`, `ItemForm`, `VariantsPanel` and `ItemImport`, with an HTTP port and one in memory for stories and tests. The page passes the units and opens the form. The server pages by the last code, so `ItemPager` turns page numbers into codes. With "Incomplete only" on, the footer counts the items seen so far, plus one while more follow, because the list read has no such total. `ItemForm` creates and edits an item. It sends only the attributes that changed, and `value: null` for one that was emptied. After a version conflict it reads the item again, because the refusal carries no attribute values. `VariantsPanel` lists the item's variants and says whose value each attribute shows; its form holds only the variant's own values. Both forms share `use-record-form.ts` (the draft, its save and its refusals) and `use-form-exit.ts` (leaving with unsaved changes). `ItemImport` sends the chosen file to the server, which reads it, and keeps the `commandId` when no answer comes, so that the same import can be sent again.

### Item file

`previewItemImport` checks a .csv or .xlsx file of new items and writes nothing. Its routes are `GET /v1/master-data/items/import/template` (view), `POST /v1/master-data/items/import/preview` and `POST /v1/master-data/items/import` (save); an upload has the parts `file` and `payload`. The first sheet is read, with the headers in its first row. A .csv file is UTF-8. An import never changes an existing item. At most 2,000 rows and 2 MB. The upload says how the file writes numbers (`decimalSeparator`) and dates (`dateFormat`), and nothing is guessed. A refused row names each fault with its code, the column, the reason and the text in the file. Headers match ignoring letter case and extra spaces. A file with an unknown column, without a needed one or with one twice is refused before any row is read. `buildItemImportTemplate` makes the empty workbook.

`commitItemImport` saves a file whose rows are all ready, as one command in one transaction: every item or none. The rows are part of the command, so the same `commandId` answers a repeated send with the stored result and refuses another file. A new `commandId` for a saved file is refused, because the codes exist.

| Column | Needed | What it holds |
| --- | --- | --- |
| `code` | yes | The item's code. Refused when it exists, or is in an earlier row, ignoring case |
| `name` | yes | The item's name |
| `base_unit` | yes | The tenant's code of an active unit |
| `base_decimals` | yes | A whole number, at most what the unit takes |
| `round_mode` | no | `half-up` (when empty) or `half-even` |
| `class` | no | The code of an item class of the pack |
| `attribute.<code>` | no | One per pack attribute that applies to items. A decimal has the upload's separator and no grouping (`1.250` or `1,250`) and is in the attribute's unit; a date has the upload's date format; yes or no is `true` or `false` |

## Glossary

| Term | Meaning |
| --- | --- |
| item | A tenant's product or material row: code, name, base unit, decimals and rounding |
| variant | A form of one item (code, label, optional SKU and GTIN) |
| attribute | A typed property of an item or a variant, such as a storage condition. The pack topic `attribute-definitions` defines each one |
| item class | One group per item from the pack topic `item-classes`; it names the attributes its items must have |
| subject | The item, or the one variant, that an attribute value belongs to. `subject_version` is that item's or variant's version after the save |
| attribute value | One added row of `attribute_value` for a subject. The row with the highest `subject_version` is the current one; a `cleared` row means there is none |
| current value | The newest saved value of a code. After a cleared value there is none |
| own value | A value saved on the variant itself. Where a code applies to both, it wins over the item's |
| incomplete item | An item without a value for an attribute its class requires |
| base unit | The unit quantities of the item are stored in (`reference.unit_of_measure`) |
| checked id | A UUID that names another module's row; the write path confirms it, there is no foreign key |
| listener | A host-registered callback that runs inside the item write, before commit |
| party | A business partner of the tenant: code, name and one role (`supplier` for now) |
| supplier | A party with the role `supplier`; purchasing names it by id |
| copy | Another module's local rows for an item, kept current by the listener or the feed |

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Migration fails on a foreign key to another module's schema | Cross-module ids are checked ids, not FKs. Point at a table in `master_data` only, or drop the FK and check in the write path |
| An item write fails with a listener error | A registered copy listener threw; the whole write rolled back. Fix the listener or unregister it |
| A variant write is refused for an inactive item | Create needs an active item; activating a variant also needs the item active. Deactivate the variant, or reactivate the item first |
| A save fails with "the host supplied no `definitions`" | The write carries attribute values, sets a class, or adds or activates a variant of an item with a class, and `MasterDataWriteDeps.definitions` is not set. Pass the parsed pack topics |
| A value is refused with "is not defined" | The code is not in the pack topic `attribute-definitions` of the packs the host loaded |
| A save is refused with "requires attribute" | The item's class requires a value that the item, or the variant it names, does not have. Send the value in the same save, or set the variant's value first |
| The list shows a dash for the unit | The unit is not in the `units` the page passed to `ItemList` |
| A saved attribute is empty in the form | The pack now gives it another type or unit. The old value stays until someone enters a new one |
| An import is refused with `item_rows_refused` | At least one row has a fault. The answer names each row and column; the preview of the same file shows them all |
| An item file row is refused with "A number cell keeps 15 digits" | The spreadsheet holds a long number as a number, so its last digits may be lost. Format the column as text, as the template does |
| An item file row is refused with `The number has "," in it` | The upload names the other decimal separator, or the number has digit grouping. Choose the file's separator, or take the grouping out |
| A party is refused with "Another party already has this code." | Party codes are unique per tenant ignoring case; pick another code |
