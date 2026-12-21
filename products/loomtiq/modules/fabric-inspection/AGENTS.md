# fabric-inspection

Work only in this module. Domain code does not import Nest, Drizzle, or another module's internals. The public surface is `index.ts`. Its Postgres schema name is `fabric_inspection`.

- Edition module, tagged `industry:apparel`. Apparel words are allowed here and nowhere in `core/` or `platform/`.
- Import `core/quality` only through its `index.ts`, and never another industry's module. Core never imports this module.
- A decimal in the parameters is a string. The schema refuses a JSON number where a decimal belongs ([ADR-0026](../../../../design/decisions/0026-quality-and-inspection.md) D4).
- The module has only `domain/` for now. Add `application/`, `infra/` or `api/` when a task needs one.
