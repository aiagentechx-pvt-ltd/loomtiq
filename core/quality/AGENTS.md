# quality

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Postgres schema `quality` is configured in `infra/`. Add tables with a reviewed migration.

Quality imports no peer module (`@loomtiq/purchasing`, `@loomtiq/inventory`, `@loomtiq/master-data`). Items, suppliers and stock-status changes arrive through `QualityPorts`, wired by the host. A request number is allocated after validation, never before.

Moving a lot to an inspection place and reading where lots sit need two optional ports: `transferStock` (inventory's transfer as a nested call; the move throws without it) and `lookupStockPlaces` (a stock key to its place; the worklist leaves `place` out without it). Both are wired by the host.

The create command needs `lookupStockPlaces` for a request made from handling units (`stockKeys`) and throws naming the port without it. Its `inspection_request_stock_key` table is append-only (listed in `infra/migration.json`); only `infra/request-stock-key-repository.ts` writes it.

Standards, the defect catalogue and scoring methods arrive through the optional ports `standards`, `defectCatalogue` and `scoringMethods`, wired by the host; the host reads the pack files and resolves the message keys into words. The pack topics are `standards` and `defects` (`domain/pack`), checked by `checkQualityPack`. A scoring method (`domain/scoring`) is a pure function: no database, no clock, no module imports, and the same output for the same input in any order of defects. Parameters are stored as `canonicalParams` text; a decimal is a string, never a JavaScript number. Module code names no industry; an edition module registers its methods.

Result lines (`characteristic_result`, `defect_record`, `result_void`) are append-only: only `infra/result-line-repository.ts` writes them, with inserts alone. A correction is a void row with a reason, never an update (ADR-0026 D3). Every capture command locks the unit row first (`application/capture-support.ts`) and refuses a finished unit. Recording a measurement needs the `standards` port and a defect needs `defectCatalogue`; each throws naming the port when it is missing.

Starting an inspection locks the request row, checks its version and writes the inspection and its units in one command (`application/start-inspection.ts`); only `infra/inspection-repository.ts` writes those two tables. It needs the `standards` and `scoringMethods` ports and throws naming the one that is missing; `readInspectionSetup` needs `standards`. The inspection keeps the standard's parameters as `canonicalParams` text.

Results are stored in `unit_result`, `lot_result`, `result_measure` and `disposition_line` (`infra/result-schema.ts`), all append-only and listed in `infra/migration.json`. A unit and an inspection each have one result; a measure belongs to exactly one of the two. A mixed decision is stored as `partial_release` with one `disposition_line` per stock key. Nothing writes these tables until the commands that finish a unit and an inspection exist.
