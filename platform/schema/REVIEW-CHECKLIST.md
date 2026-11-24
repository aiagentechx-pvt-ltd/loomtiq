# Review checklist

Tick these in the pull request before review. CI enforces the gates; the ticks say you looked.

## Hostile data

- [ ] **S-1.** No hidden fallbacks. An unsupported document, unknown widget or condition that cannot be checked is a visible error or warning. The renderer does not invent a value the schema does not state.
- [ ] **S-2.** Tampered read-only values are rejected, including primitive array items. Odd names (`.` `[` `/` `~`) stay one field. Oversized and over-deep records fail before the walk.
- [ ] **S-3.** A destructive action uses the armed confirmation (`useArmedAction`): arm, then confirm, and the hint clears.
- [ ] **S-5.** Host `regExp` is passed through to validation. The default JavaScript `RegExp` is not treated as linear-time.
- [ ] **S-6.** `__proto__`, `constructor` and `prototype` are rejected at any depth on records, schemas and UI documents, and the error names the key. A top-level key blocks submit like a nested one.
- [ ] **S-7.** Byte size is decided before any deep walk. Depth and unsafe-key scans run only after that check.

## Money and decimals

- [ ] A money or quantity field is a decimal string with the canonical pattern and a scale. No path turns it into a JavaScript number: input, paste, CSV import, line totals, display, sorting and server validation.
- [ ] A value with more places than the scale is rejected, never rounded. A JSON number where a decimal string is required is rejected by `validateSubmission`.
- [ ] Arithmetic and formatting use `@loomtiq/money`. A currency outside the money table is a visible error.

## Rendering

- [ ] **SSR.** `renderToString` and `renderToStaticMarkup` of the schema markup contain no `style=` attributes. Geometry is applied after mount.
- [ ] **Cache key.** The form model key includes the data schema, UI schema, mode, widget names and display names. Blanking any part must not share a model.
- [ ] **Reference.** Acceptance tests compare against the real reference, not a copy of the renderer. Form label order and widgets are compared with `@rjsf/core` 6.11.0.
- [ ] **antd.** Only tokens and `lmtq-` classes. No `.ant-*` override and no deprecated antd prop.

## Gates

- [ ] `nx run-many -t lint typecheck test build` is green for every `schema-*` project, and coverage stays at or above the thresholds in each `vitest.config.ts`. Display-only files are the only exclusions, and each exclusion has a comment saying why.
- [ ] `nx run schema-conformance:guards` is green: every guard in `scripts/guard-removal.mjs` fails a test when removed.
- [ ] `nx run schema-playground:e2e` is green, including the accessibility checks and the 10k-row scroll.
- [ ] `nx run schema-designer:bundle-budget` is green.
- [ ] Local Stryker on the changed critical modules is pasted in the pull request. Critical modules are read-only collection and enforcement, the size gate, unsafe keys, `validateSubmission`, `consistency.ts`, `decimal.ts`, `placement.ts`, pointer read and write, `branches.ts`, `match.ts` and `condition.ts`. The break threshold is 80. Every Stryker disable comment states a reason. Survivors are fixed in that pull request.

## Test policy

- [ ] **One test per rule.** Security, validation and rule tests each get one solid test, not several near-duplicate variations.
- [ ] **Light display checks.** Display-only code gets a few light checks, not exhaustive coverage.
- [ ] **Assert behaviour.** No tests that only assert something exists, or that the error panel is absent.
