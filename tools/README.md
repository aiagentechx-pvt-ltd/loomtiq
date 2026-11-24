# Tools

Generators live in `@loomtiq/workspace-plugin` (`tools/workspace-plugin`).

```bash
pnpm exec nx g @loomtiq/module --tier=core --name=<m>
pnpm exec nx g @loomtiq/module --tier=product --product=loomtiq --name=<m>
```

The generator writes `domain/`, `application/`, `infra/`, `api/`, `tests/`, `index.ts`, `README.md`, and `AGENTS.md`, plus the Nx project tags `module:<name>`, `type:domain`, `type:application`, `type:infra` and `type:api`, and the tier tag: `tier:core` for a core module, `product:<product>` for an edition module. It also adds the TypeScript path that points at `index.ts`: `@loomtiq/<name>` for a core module, `@<product>/<name>` for an edition module.

A core module is placed at `core/<name>`, with its screens in its own `ui/` project. For an edition module:

Operational names: inventory, quality, purchasing, sales, production, logistics, finance, workforce, assembly, packing, plating, coating, processing. They are placed at `products/<product>/modules/<name>`.

Supporting names: master-data, reference, finance-core, org, access, integration, reporting. They are placed at `products/<product>/modules/supporting/<name>`. Schema `master-data` is `master_data`.

A name outside these lists is placed at `products/<product>/modules/<name>` and the generator prints a warning.

## Dependency licences

`pnpm licenses:check` fails when a production dependency has a licence outside `tools/licenses/policy.json`. CI runs it on every pull request.

- **Allowed:** permissive licences such as MIT, Apache-2.0, ISC and BSD, plus MPL-2.0, whose copyleft covers only that package's own files when used unmodified.
- **Expressions:** `A OR B` passes when either side is allowed; `A AND B` needs both.
- **Not allowed:** anything else, including GPL, AGPL, SSPL, and packages that declare no licence.
- **Exceptions:** an exception names one exact package version, the reason, and the issue that removes it. Changes to the policy need review by the Office of the CTO. An exception that no longer matches a dependency fails the check, so the list cannot go stale.

`pnpm licenses:test` runs the tests for the licence-expression rules.
