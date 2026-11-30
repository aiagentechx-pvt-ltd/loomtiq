# master-data

Tier `core`. Postgres schema `master_data.*`. Nx tags: `product:loomtiq`, `module:master-data`, `type:domain`, `type:application`, `type:infra`, `type:api`.



## Glossary

| Term | Meaning |
| --- | --- |
| item | A tenant's product or material row: code, name, base unit, decimals and rounding |
| variant | A form of one item (code, label, optional SKU and GTIN) |
| base unit | The unit quantities of the item are stored in (`reference.unit_of_measure`) |
| checked id | A UUID that names another module's row; the write path confirms it, there is no foreign key |

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Migration fails on a foreign key to another module's schema | Cross-module ids are checked ids, not FKs. Point at a table in `master_data` only, or drop the FK and check in the write path |
