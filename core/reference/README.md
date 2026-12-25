# reference

Postgres schema `reference`: the global master (named lists of values such as the warehouse types, list `GTM`), places (a level, a parent, a code and a name, with the levels of each country in a country pack), tenant units of measure mapped to the standard unit codes in `platform/quantity`, and per-item unit conversions (engineering plan).

Migrations `0000_note` and `0001_drop_note` create and then remove a sample table that exercised the write pipeline. `0002_reference_masters` adds the six tables. Add new migrations after them; never edit them.

Integration tests run against a private cluster: `pnpm exec nx run core-reference:integration-test`.

## Glossary

| Term | Meaning |
| --- | --- |
| Unit lookup | `isActiveUnit`, `readUnitCodes` and `readUnitsByCodes` (tenant unit code to id, standard code, decimals and active flag): reads the host gives to master data and inventory, inside the caller's transaction |

## Troubleshooting

| Symptom | Check |
| --- | --- |
| A unit is missing from `readUnitCodes` | The unit belongs to another tenant (row-level security hides it), or the id is wrong |
| A code is missing from `readUnitsByCodes` | The code is not in this tenant's unit list (another tenant's units are hidden), or it is misspelt; case does not matter |
