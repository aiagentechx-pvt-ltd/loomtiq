# Tools

Generators live in `@loomtiq/workspace-plugin` (`tools/workspace-plugin`).

```bash
pnpm exec nx g @loomtiq/module --tier=core --name=<m>
pnpm exec nx g @loomtiq/module --tier=product --product=loomtiq --name=<m>
```

The generator writes `domain/`, `application/`, `infra/`, `api/`, `tests/`, `index.ts`, `README.md`, and `AGENTS.md`, plus the Nx project tags `module:<name>`, `type:domain`, `type:application`, `type:infra` and `type:api`, and the tier tag: `tier:core` for a core module, `product:<product>` for an edition module. It also adds the TypeScript path that points at `index.ts`: `@loomtiq/<name>` for a core module, `@<product>/<name>` for an edition module.

To add the `ui/` project to a core module that has none, run the generator with `--tier=core --name=<m> --uiOnly`. It writes only `ui/` and the alias `@loomtiq/<m>/ui`. Then edit three files by hand:

- the module's `tsconfig.json`: exclude `ui/**`;
- its `vitest.config.ts`: include `ui/**/*.spec.ts`;
- `eslint.config.mjs`: add the alias to the public entries.

A core module is placed at `core/<name>`, with its screens in its own `ui/` project. For an edition module:

Operational names: inventory, quality, purchasing, sales, production, logistics, finance, workforce, assembly, packing, plating, coating, processing. They are placed at `products/<product>/modules/<name>`.

Supporting names: master-data, reference, org, access, integration, reporting. They are placed at `products/<product>/modules/supporting/<name>`. Schema `master-data` is `master_data`.

A name outside these lists is placed at `products/<product>/modules/<name>` and the generator prints a warning.

## Local gate

`pnpm gate` runs every step of the local gate in the root `AGENTS.md`, one at a time, and stops at the first failure. It has no option to skip a step. It uses Docker for the database when Docker is running, and `pnpm db:setup:native` otherwise. The integration tests it runs are those of the projects whose own files changed since `origin/main`, uncommitted and untracked files included.

| Problem | Fix |
| --- | --- |
| It stopped at a step | Fix what that step printed and run `pnpm gate` again; the Nx cache skips the lint, typecheck, test and build work that already passed |
| `pnpm db:setup:native` asks for `DB_ADMIN_URL` | Docker is not running: start it, or set that value in your `.env` |

`pnpm gate:test` runs its tests (CI runs them too).

## Pre-commit hook

`pnpm install` points git at `.githooks/`: the `prepare` script, `tools/git-hooks/install.mjs`, sets `core.hooksPath` when it is not set. It leaves a path of your own alone, and does nothing where there is no git, as in the Docker builds. Before each commit, `tools/git-hooks/pre-commit.mjs` runs:

- ESLint on staged `.ts`, `.tsx`, `.mts`, `.cts`, `.js`, `.jsx`, `.mjs` and `.cjs` files, from the root with `eslint-suppressions.json`, as the Nx lint target does;
- Prettier on staged code, JSON, CSS and YAML files, new problems only: a file that is new, or was formatted at HEAD, must stay formatted; a file that was already unformatted before the commit (at HEAD under its earlier name if it was moved, or on the branch being merged in) passes, so a small fix, a move or a merge never forces a reformat of the whole file. Markdown and drizzle-kit's `migrations/meta/` files are not checked. CI has no Prettier step, so this is the only format check.

It reads the working-tree copy of each staged file, so stage the whole file. It prints the fix commands when it fails. `git commit --no-verify` skips it; CI still lints, but nothing else checks formatting. `pnpm hooks:test` runs its tests (CI runs them too).

| Problem | Fix |
| --- | --- |
| The hook does not run | Run `pnpm install`, or `git config core.hooksPath .githooks` once in the clone |
| "No cached ProjectGraph is available" | The module-boundary rule needs the Nx graph; run any `nx` command once (for example `pnpm exec nx show projects`). CI checks the boundaries either way |
| Hooks you kept in `.git/hooks/` stopped running | `core.hooksPath` replaces that folder for every worktree of the clone; move them into `.githooks/` |
| "The git hooks of this repository are off" | You have a `core.hooksPath` of your own, and `pnpm install` leaves it. To use the repository's hooks, run `git config core.hooksPath .githooks` in the clone |

## Pre-push hook

Before each push, `tools/git-hooks/pre-push.mjs` scans the commits the remote does not have yet with gitleaks and `.gitleaks.toml`. It also reads what was typed while a merge conflict was solved, as the CI scan does. A push that holds a secret is refused, and the secret is hidden in the output. Commit messages and tag messages are not scanned, here or in CI. It needs git 2.36 or later. `git push --no-verify` skips it; CI scans the commits once a pull request is open.

gitleaks is pinned in `tools/gitleaks/gitleaks.mjs` by version and sha256. The first push downloads it to your cache folder (`~/.cache/loomtiq`, or `%LOCALAPPDATA%\loomtiq` on Windows). To move to a new version, change the version and the five sums there, from the release's checksums file, and the version and sum in `.github/workflows/secret-scan.yml`.

| Problem | Fix |
| --- | --- |
| A commit holds a real secret | Take it out of the commit itself (`git commit --amend`, or `git rebase`). A new commit that deletes the line is not enough. If it was pushed before, revoke it first |
| The finding is not a secret | See the notes at the top of `.gitleaks.toml`; a change to that file needs review by the CTO office |
| "the secret scan could not run" | The download or the scan failed, or git is older than 2.36; the message says why. Fix it, or push with `--no-verify` and let CI scan the pull request |

## Static analysis

`.github/workflows/static-analysis.yml` scans the code with Semgrep on pull requests into `main`, or by hand from the Actions tab. Any finding fails the job. A task pull request into `develop` is not scanned, so a finding can first show on the pull request from `develop` into `main`. To scan on your own machine, install the version pinned there (`pip install semgrep==<version>`) and run the command of its last step.

| Problem | Fix |
| --- | --- |
| The finding is not a risk | Put the reason and `nosemgrep: <rule id>` above that line, as the top of the workflow file shows |
| The finding is in code the pull request did not change | The rule packs have no version to pin, so a new rule can flag old code. Fix or silence that line in its own pull request |

## Industry words in shared code

`workspace-plugin/src/neutral-core.spec.ts` fails when a file in `core/` or `platform/` uses a word of the paints edition (rule 8).

| Problem | Fix |
| --- | --- |
| `platform/x.ts:12 uses "paints"` | Use a neutral word. If it is the verb, reword it ("draws both rows"). If the file must name the word, add it to `allowedFiles` in the spec with the reason |

## Dependency audit

`pnpm audit --prod --audit-level=high` fails when a production dependency has a known high or critical advisory. CI runs it as its own job whenever a pull request into `main` starts a run.

| Problem | Fix |
| --- | --- |
| A new advisory | Move the dependency to a fixed version. If that has to wait, add the advisory to `auditConfig.ignoreGhsas` in `pnpm-workspace.yaml`, with a comment that says why it can wait and names the issue that removes it |
| The registry does not answer | Run the job again. Do not add an exception |

pnpm does not report an exception that is no longer needed, so remove it in the change that moves the dependency.

`pnpm.overrides` in `package.json` moves a package that comes in through another one to a fixed version. `plist` is forced two major versions up for `simple-plist`, part of Expo's native build configuration. Before you change that line, run `expo config`, `expo prebuild`, a `simple-plist` read and write, and the Android build.

`rolldown>@rolldown/binding-wasm32-wasi` is set to `-`, which drops that optional dependency of `rolldown`: a build for WebAssembly machines that nothing here uses. It shares `@emnapi/wasi-threads` with `@gorules/zen-engine-wasm32-wasip1`. With both in the lockfile, an install into an empty pnpm store leaves the shared package out, and `pnpm licenses:check` fails. When `rolldown` or `@gorules/zen-engine` moves, try without the line: run `pnpm install` into an empty store, then `pnpm licenses:check`.

## Worktrees

`pnpm worktree:link`, run in a new worktree, links the `node_modules` folders of the main checkout, so lint, type checks, tests and builds run without `pnpm install`. It refuses when that install was made from another `pnpm-lock.yaml`. `pnpm worktree:unlink` removes the links, and `pnpm worktree:remove <path>` removes a worktree that has none.

- **Never run `pnpm install`, `pnpm add` or `pnpm remove` in a linked worktree.** It would change the install of every checkout that shares it. A task that changes the lockfile unlinks first and has its own install.
- **Run the web app from a worktree with its own install.** In a linked one the dev server answers 403 for the font files, because they lie outside the worktree, and the screens show fallback fonts.
- **After an install in the main checkout,** run `pnpm worktree:unlink` and `pnpm worktree:link` in each linked worktree. The lockfile is compared only when linking.
- **Do not delete a linked worktree with `git worktree remove` or by hand.** On Windows that can go through the link and empty the shared install.

| Problem | Fix |
| --- | --- |
| "does not match" | The branch has another lockfile than the main checkout. Run `pnpm install` in the worktree |
| "already exists" | The folder is a link or an install of its own. For a link, run `pnpm worktree:unlink` and link again |
| "still links node_modules" | Run `pnpm worktree:unlink` in that worktree, then remove it again |

`pnpm worktree:test` runs the tests (CI runs them too).

## Dependency licences

`pnpm licenses:check` fails when a production dependency has a licence outside `tools/licenses/policy.json`. CI runs it on every pull request.

- **Allowed:** permissive licences such as MIT, Apache-2.0, ISC and BSD, plus MPL-2.0, whose copyleft covers only that package's own files when used unmodified.
- **Expressions:** `A OR B` passes when either side is allowed; `A AND B` needs both.
- **Not allowed:** anything else, including GPL, AGPL, SSPL, and packages that declare no licence.
- **Exceptions:** an exception names one exact package version, the reason, and the issue that removes it. Changes to the policy need review by the Office of the CTO. An exception that no longer matches a dependency fails the check, so the list cannot go stale.

`pnpm licenses:test` runs the tests for the licence-expression rules.

## Pack check

`pnpm packs:check` checks every pack under `packs/` (CI runs it too), and `pnpm packs:test` runs its tests. It refuses:

- a manifest whose `id` or `kind` differs from its folders;
- a topic file that no module declares or that does not fit its schema;
- a topic or language file whose name does not end in `.json`, because the API would not read it;
- a key in a pack file that does not start with `pack.<id>.`, or that has no words in `i18n/en.json`;
- a `pack.<id>.` key in a language file that no pack file uses;
- any other key in a language file, unless it translates a key that the product or a pack defines. An industry pack's `en.json` may translate nothing, because English is the source;
- a topic, or a key in one language, that an industry pack and a country pack both hold. Every such pair under `packs/` is compared. Two packs of one kind may share both;
- an item class that requires an attribute the same pack does not define in `master-data/attribute-definitions.json`;
- an attribute code that both `master-data/attribute-definitions.json` and `inventory/attribute-definitions.json` of one pack define.

## Sign-in bundle budget

`pnpm bundle:check` fails when the scripts and stylesheets that the built web `index.html` names weigh more than `maxGzipBytes` in `tools/bundle-budget/budget.json`. The browser loads them all before the sign-in page shows. Fonts and pages loaded on demand do not count. Run `pnpm exec nx run loomtiq-web:build --skip-nx-cache` first. CI runs both on every pull request into `main`.

| Problem | Fix |
| --- | --- |
| The bundle is over the budget | Find what the entry now imports (the check lists each file and its size) and load it from a lazy route. Raise the budget only in a reviewed change that says what grew |
| "No web build at …" | Run the build named in the message |

`pnpm bundle:test` runs its tests. The schema packages have their own budget ([platform/schema](../platform/schema/README.md)).
