# production

Tier `core`. Postgres schema `production.*`. Nx tags: `tier:core`, `module:production`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/production`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

Decision: [ADR-0039](../../design/decisions/0039-production-orders.md). The module has its name and permissions so far; the tables, commands and screens come in later tasks.

## Glossary

| Term       | Meaning                                                                                                            |
| ---------- | ------------------------------------------------------------------------------------------------------------------ |
| Recipe     | The list of materials for one output item. It has versions; a published version never changes.                     |
| Order      | This much of one item, made from one recipe version, with a status of its own.                                     |
| Dispensing | Taking a weighed or counted quantity from a lot at the production place and consuming it against an order line.    |
| Output     | What an order brings into stock: its main output, any co-products and by-products, and the pieces it is packed in. |
| Tolerance  | The percentage allowed under and over a line's quantity, judged on the total dispensed.                            |
| Yield      | What an output brought in, against what was expected of it.                                                        |
| Loss       | The bulk consumed in packing beyond the expected quantity.                                                         |
| Deviation  | A new limit for one order line, accepted with a reason by somebody who then cannot dispense against it.            |

## Permissions

| Key                             | Allows                                                              |
| ------------------------------- | ------------------------------------------------------------------- |
| `production.recipe.view`        | Reading recipes and their versions                                  |
| `production.recipe.save`        | Writing a draft version                                             |
| `production.recipe.approve`     | Publishing a version somebody else wrote, and retiring one          |
| `production.order.view`         | Reading orders                                                      |
| `production.order.save`         | Drafting an order                                                   |
| `production.order.edit`         | Completing an order, and reversing one of its postings              |
| `production.order.approve`      | Releasing and closing an order                                      |
| `production.order.cancel`       | Cancelling an order nothing was posted against                      |
| `production.dispensing.save`    | Dispensing materials                                                |
| `production.dispensing.approve` | Accepting a deviation; the same person cannot then dispense with it |
| `production.output.save`        | Reporting output                                                    |

The stock postings inside these commands also need inventory's own keys.

## Troubleshooting

| Symptom                                                 | Likely cause                                                                        |
| ------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| `module-boundary.spec.ts` lists a file under TC3 or TC4 | The file imports below another module's `index.ts`, or inventory imports production |
| `module-boundary.spec.ts` lists a file under TC5        | The file uses an industry word; the list is `industryWords` in that spec            |
