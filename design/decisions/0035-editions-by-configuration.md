# ADR-0035: Editions by configuration: one industry template plus country templates, chosen at start

|           |                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Status    | **Accepted by the owner and the CTO office, 25 Dec 2026**: D1 to D7 as written, and the default for every question in "Decisions on open questions"                                                                                                                                                                                                                                                          |
| Builds on | [ADR-0002](0002-tiers-platform-core-editions.md) (an edition is configuration), [ADR-0003](0003-editions-and-packs-on-main.md) (industry differences are packs), [ADR-0024](0024-pack-format-and-loading.md) (pack format; the host loads packs at start), [ADR-0026](0026-quality-and-inspection.md) decision 5 (scoring methods in a registry), [paints edition plan](../paints-edition-plan.md) §6 and §7 |
| Changes   | Makes ADR-0024 decision 5 real: "the packs its edition switches on" becomes one setting the host reads at start, in place of the fixed apparel folder                                                                                                                                                                                                                                                        |
| Unblocks  | Lane E of the paints edition plan: the setting, the edition table, the start check, and loading a second industry's pack                                                                                                                                                                                                                                                                                     |

## Context

ADR-0002 says an edition is configuration: the same product with one industry's pack and modules switched on. The code can run only one edition. What the code does today, checked in the repository:

- **The API loads the apparel pack and no other.** `products/loomtiq/apps/api/src/modules/pack-source.ts` finds `packs/industry/apparel` by walking up the folders (`DEFAULT_APPAREL_PACK_ROOT`). Every loader defaults to that root, and two carry the industry in their names (`loadApparelStockStates`, `loadApparelPackageTypes`).
- **The input `apparelPackRoot` appears 43 times in 8 files** of `products/loomtiq/apps/api/src`: `app.module.ts`, `modules/ports.ts`, `modules/labelling-ports.ts`, three integration files and two unit specs.
- **The 4-point scoring method is always registered.** `modules/ports.ts` says why: "Apparel is the only edition, so its method is registered whatever the pack lists."
- **A standard that names an unregistered method already stops the start** (`loadQualityPack`).
- **The web app imports two apparel screens directly:** the capture screen in `apps/web/src/modules/quality/inspection-page.tsx` and the point limits in `point-limits-page.tsx` beside it. Both sit behind core quality permissions, so anyone who may capture an inspection would see them in any industry.
- **`packs/country` does not exist, but country data does.** `core/reference/packs/india.ts` holds one country's place levels as TypeScript inside a core module. Its index says it stays there until the country pack platform exists.
- **The pack check lists the known modules and topics by hand** (`tools/packs/check-packs.mjs`) and fails a topic no core module declares.
- The root `AGENTS.md` once called ADR-0002 "proposed". ADR-0002 was accepted on 21 Dec 2026, and that wording is gone.
- **Two limits are already recorded.** Packs load for the whole deployment, so two industries cannot share one (gap G11 in the [product scope](../inventory-product-scope.md)). ADR-0026 Q17 defers a lint rule on `industry:*` imports until a second industry's module exists.

## Decision

### D1. A deployment runs one industry template and any number of country templates

- A **template** is a pack (data) and, only where an industry needs code, its edition modules.
- One setting, read when the API starts, names exactly one industry template and zero or more country templates. The first task fixes the setting's name.
- **The API refuses to start** when the setting:
  - names a template that has no pack folder;
  - names a pack whose `id` or `kind` in `pack.json` differs from its folder;
  - names two industry templates, or the same country twice;
  - names a pack that fails its schema check;
  - names a country template but no industry template;
  - leads to an industry pack and a country pack giving one topic (D3).
- The start check collects every problem and prints them together, each naming the template and the file. A person fixes the setting once, not once per error.
- The choice holds for the whole deployment and until the next start.

### D2. One table in the product host says which modules an industry needs

- Modules are code, so a pack cannot list them. The product host holds one typed table: an industry's key, and the edition modules it switches on. Apparel's row has the fabric inspection module today, and cutting later.
- An industry with no row runs on its pack alone.
- An edition module exports what it adds: scoring methods, permission keys, settings groups, API routes. The host registers these **only for the modules of the chosen template**. A module that is not switched on has no route, no permission in the catalogue and no menu entry.
- Core never reads the table and never learns the industry's key (rule 8).

### D3. A country template is a pack that carries words and formats, never code

A pack under `packs/country/<code>` may carry:

- languages: files that translate words the product or a loaded pack already has, and the pack's own words;
- the units shown by default, for example metres or yards;
- date and number formats;
- wording rules for labels, meaning the statements a label must carry.

Language files are not a topic. They stay in `i18n/<language>.json` (ADR-0024 decision 3), both kinds of pack may have them, and only "Words cannot clash" below applies to them. The rules for the rest:

- **Each topic has a schema owned by the core module that reads it** (ADR-0024 decision 2). The first task of a topic adds its schema. This ADR fixes the rule, not the topics' fields.
- **An industry pack and a country pack never give the same topic.** If they do, the API refuses to start and names both files. There is no merge order to remember.
- **Two country packs may give the same topic.** The reader asks for one country, by its code, and gets that country's file. A place with no country pack gets the product's own default.
- **Words cannot clash.** A key that a pack **defines** starts with `pack.<id>.`, as the apparel pack's do. A language file may also **translate** a key that exists elsewhere. The pack check refuses a translation of a key nobody defines. It also refuses two files that give one key in the same language, whether they define it or translate it, unless the files belong to two packs of the same kind. Between two country packs, the reader takes the file of the country it asks for.
- **Rules never live here.** A tax or statutory calculation is not a country template.

### D4. The scoring registry is core's methods plus the chosen modules' methods

- Core registers its own methods for every deployment. The chosen edition modules add theirs (D2).
- A standard that names an unregistered method stops the start. This exists today and stays.
- **A method decides which screens a person sees.** The web app keeps one table from method key to its screens: the capture screen, and the limits page where the method has settable limits. The screen then follows the standard, not the industry. A method that no loaded standard uses shows neither.

### D5. An operating model is not a template

Sub-stores, branches, shops, dark stores, sales channels and outside stores (product scope §3, models A, B, C1 and C3) are core features and connectors. They combine with any template. A business that only stores and sells runs an industry pack and has no edition module.

### D6. With no setting, the edition is apparel

- A deployment that leaves out the whole setting runs `apparel` with no country template, as today. Existing deployments need no change. A setting that is present but incomplete is an error (D1), not a default.
- The start log names the templates in use and says whether they were set or defaulted. A forgotten setting is then visible in the first lines of the log.

### D7. The web app and the field app hold no setting

- They already show a route or a menu entry only to someone who holds its permission. A module that owns its permission keys and is off adds none to the catalogue (D2), so its screens never appear.
- The fabric inspection module owns no key: its two screens use core quality's. D4's method table switches those.
- The apps read the methods in use from the API. They need no edition setting of their own, and cannot disagree with it.
- Every edition ships in the same build (ADR-0002). Hiding a screen is not the control: the API has no route for a module that is off.

## Decisions on open questions

These are the recorded defaults. The owner and the CTO office accept or change them with this ADR.

| #   | Question                                               | Default                                                                                                                                             |
| --- | ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | The edition when nothing is set                        | `apparel` (D6). The alternative is a required setting: safer for a new deployment, but every existing one would need a change before its next start |
| Q2  | An industry pack and a country pack give one topic     | The API refuses to start (D3)                                                                                                                       |
| Q3  | The setting's name and form                            | Left to the first task. It is one setting, not one per module                                                                                       |
| Q4  | Changing the industry of a deployment that holds stock | Not supported. Stock carries the old pack's attribute codes and unit types. The task's deployment note says so                                      |
| Q5  | The place levels in `core/reference/packs/india.ts`    | They stay until the first country pack. The task that adds `packs/country/<code>` moves them, with its own issue                                    |
| Q6  | The demo seed                                          | It belongs to a template. The apparel seed refuses to run in a deployment that uses another                                                         |

## Consequences

- **Host files:** `app.module.ts`, `modules/ports.ts`, `modules/labelling-ports.ts`, `modules/pack-source.ts` and `modules/place-zone-labels.ts` take one edition input in place of `apparelPackRoot`. So do the five test files that pass it: `integration/host-support.ts`, `integration/allocation-host.integration.spec.ts`, `integration/write-refusals-host.integration.spec.ts`, `modules/ports.spec.ts` and `modules/place-zones-pack.spec.ts`. The specs `apparel-quality.spec.ts` and `apparel-package-weight.spec.ts` import the fixed root and change with it. The loaders lose "Apparel" in their names.
- **Web:** the inspection page and the point limits page pick their screens from the method table (D4). Other routes and menu entries follow the permissions, as today (D7).
- **Languages:** the host reads only `en.json` and turns keys into English once, at start. The first language task must keep every language and choose per request. Until then a language file has no effect.
- **Pack check:** it learns the `country` kind's topics as core modules declare them, checks the key prefix and the translations (D3), and reports a topic given by both an industry and a country pack.
- **Lint rule:** the `industry:*` constraint of ADR-0026 Q17 falls due when the second industry's first module arrives.
- **No tables, no contracts for the choice itself, and no migration.** The method table (D4) needs two optional fields on reads that exist: the standard's method key on the inspection read, and the list of methods in use on the menu read. The task that builds D4 adds them.
- **Apparel behaves as today.** Its integration suites pass unchanged except for the renamed input.
- **Risk:** a new industry's deployment that forgets the setting starts as apparel (Q1). D6's log line is the only guard.
- **Deployment note:** none for existing deployments. A new industry's deployment sets the setting before its first start.

### Tested against the industries

| Industry                               | What each decision gives                                                                                                                                                                                      | What stays open                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Apparel                                | D1, D6: no setting, same start. D2: one row, fabric inspection. D3: no country pack, English as today. D4: 4-point stays registered. D5: its sub-stores are core. D7: same routes and menu                    | Nothing. Today's behaviour must not change                                         |
| Paints                                 | D1, D2: its pack, and a tinting module later. D3: hazard wording by country. D4: core's `characteristic_limits` only, no 4-point. D5, D7: same core screens. D6: must be set                                  | The core capture screen for characteristic limits                                  |
| Pharma                                 | D1, D2: its pack, and a serialisation module later. D3: label wording by country. D4: characteristic limits. D5: its distribution depots are an operating model. D6: must be set. D7: no apparel screens      | Holding a whole lot (G14) is a core gap this ADR leaves alone                      |
| Aqua processing                        | D1, D2: its pack, and a size-grading module later. D3: kilograms shown, export label wording. D4: characteristic limits. D5: cold stores and outside stores are core. D6: must be set. D7: no apparel screens | Catch weight (G9, part 2)                                                          |
| E-commerce fulfilment                  | D1, D2: a pack and no row. D3: one country pack per market. D4: core methods only. D5: channels are connectors. D6: must be set. D7: core screens only                                                        | Stock in transit (G4) and availability per channel (G6)                            |
| Pharmacy chain                         | D1, D2: a pack and no row. D3: label wording. D4: core methods only. D5: shops are branches or sub-stores. D6: must be set. D7: core screens only                                                             | Store permissions (G5) and pack tiers (G17)                                        |
| A fabric mill that also makes garments | D1 refuses it: two industries                                                                                                                                                                                 | It waits for G11. Until then it runs two deployments, or one pack that covers both |

### Not in this change

- **G11:** a list of templates per tenant, and several industries in one deployment.
- **G14** (holding a whole lot) and **G9 part 2** (a second real quantity). They belong to other decisions.
- **G2, G4, G5, G6 and G17:** core gaps for stores and distribution. No template can fill them.
- The Phase 2 pack mechanism of ADR-0024: preview, and a pack version per tenant.
- Switching the edition while the API runs, and a screen to choose a template.

## Alternatives considered

| Option                                | Why not                                                                                                               |
| ------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| A list of templates per tenant        | Needs packs per tenant, which is G11. Nothing needs it before a second industry shares a deployment                   |
| One environment variable per module   | The set can be wrong in many ways: a pack without its module, or two industries' modules together. One setting cannot |
| An edition as its own folder or build | ADR-0002 rejects it: loomtiq is one set of deployables                                                                |
| Load every pack and merge             | Two industries define the same topic, such as the stock states. A merge would let the load order decide a rule        |
| Store the choice in the database      | The packs are needed before the first request, and a changed row could switch an edition under live stock             |
| A required setting with no default    | Safer, but it stops every existing deployment at its next start (Q1)                                                  |
