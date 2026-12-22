# fabric-inspection

Product `loomtiq`. Postgres schema `fabric_inspection.*`. Nx tags: `product:loomtiq`, `module:fabric-inspection`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/fabric-inspection`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

## Glossary

- **Points:** the penalty a defect adds to a unit, by its severity class (`classPoints`).
- **Band:** a range of unit points that ends at `upTo` and carries a grade and a verdict. Bands ascend strictly.
- **Grade:** the code of the band a unit's figure falls in.
