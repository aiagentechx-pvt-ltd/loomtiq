# INV-T01: The module generator creates core-tier modules

| Field | Value |
| --- | --- |
| Area | `tools/workspace-plugin/src/generators/module/` (`generator.ts`, `schema.json`, `generator.spec.ts`, the files it writes) |
| Goal | `nx g @loomtiq/workspace-plugin:module --tier core --name inventory` creates `core/inventory` with the layout and tags of the existing core modules. Product-tier generation keeps working |
| Contract | The generator gains an option `tier` (`core` or `product`, default `product`, so existing calls are unchanged). With `tier: core`, `product` is not asked |
| Generator | This task changes the generator |
| Copy this | `core/org`: its folders (`api/`, `application/`, `domain/`, `infra/`, `ui/`, `tests/`, `index.ts`), its `project.json` and `ui/project.json` (tags), its `tsconfig.base.json` alias. Compare with what the generator writes today for the product tier |
| Depends on | Nothing |
| Size | Small. About 150 changed lines |

## Do

1. Read the generator and its spec, and `core/org`'s `project.json` and `ui/project.json`.
2. Add the `tier` option to `schema.json`, with a description and an `x-prompt` choice.
3. For `tier: core`:
   - write to `core/<name>`;
   - tag the project `tier:core`, `module:<name>`, and the runtime tag `core/org` uses;
   - give the `ui/` project the tags `core/org/ui` has (it must include `runtime:web`);
   - write the alias `@loomtiq/<name>` (and `@loomtiq/<name>-ui` if `core/org` has one) to `tsconfig.base.json` once. Running twice must not duplicate it.
4. Don't generate anything into the repository in this task. Tests use a virtual tree (`createTreeWithEmptyWorkspace`), as the existing spec does.

## Acceptance criteria and checks

- **AC1** Core modules come out right.
  - **TC1** (unit) Generating `inventory` with `tier: core` writes `core/inventory/project.json` tagged `tier:core` and `module:inventory`, and `core/inventory/ui/project.json` with the same tags as `core/org/ui` (including `runtime:web`).
  - **TC2** (unit) The alias is written once, even when the generator runs twice.
- **AC2** Nothing else changes.
  - **TC3** (unit) The existing product-tier tests pass unchanged.
- **AC3** `workspace-plugin` lint, typecheck and test pass.

## Out of scope

Moving existing modules. Generating the `core/inventory` module itself (the next task does that by running this generator). Command, query or screen generators.
