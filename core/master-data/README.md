# master-data

Tier `core`. Postgres schema `master_data.*`. Nx tags: `product:loomtiq`, `module:master-data`, `type:domain`, `type:application`, `type:infra`, `type:api`.

Other modules import only `index.ts` (`@loomtiq/master-data`). The module registers `view`, `save` and `edit` for the `organisation`, `company`, `branch` and `item` screens, in the `master` group (for example `master-data.organisation.view` and `master-data.item.edit`). `GET /v1/master-data` requires view. The organisation screen and its write route live in `@loomtiq/org`.


## Glossary

| Term | Meaning |
| --- | --- |
| item | A tenant's product or material row: code, name, base unit, decimals and rounding |
| variant | A form of one item (code, label, optional SKU and GTIN) |
| base unit | The unit quantities of the item are stored in (`reference.unit_of_measure`) |
| checked id | A UUID that names another module's row; the write path confirms it, there is no foreign key |
| listener | A host-registered callback that runs inside the item write, before commit |
| copy | Another module's local rows for an item, kept current by the listener or the feed |

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Migration fails on a foreign key to another module's schema | Cross-module ids are checked ids, not FKs. Point at a table in `master_data` only, or drop the FK and check in the write path |
| An item write fails with a listener error | A registered copy listener threw; the whole write rolled back. Fix the listener or unregister it |
| A variant write is refused for an inactive item | Create needs an active item; activating a variant also needs the item active. Deactivate the variant, or reactivate the item first |
