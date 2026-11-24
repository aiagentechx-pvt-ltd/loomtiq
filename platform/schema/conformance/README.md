# @loomtiq/schema-conformance

Reference suite for rjsf 6.11.0. `@rjsf/core`, `@rjsf/utils`, and `@rjsf/validator-ajv8` are dev dependencies of this package only. They are not shipped and they are not the schema renderer.

The lists below are generated from the profile checker (`TIER_B_ANNOTATIONS`, `TIER_C_KEYWORDS`, `TIER_B_WIDGETS`, `TIER_C_WIDGETS`).

## Tier B

Rendered and validated. The designer shows these read-only. Local `#/` `$ref`, a type plus `null`, `then` adding properties, and the alt widgets are in this tier.

Annotations:

- `$comment`
- `$id`
- `deprecated`
- `id`
- `maxProperties`
- `minProperties`
- `writeOnly`

Widgets:

- `alt-date`
- `alt-datetime`
- `color`

## Tier C

Not supported in v1. `validateDefinition` returns `UNSUPPORTED_KEYWORD`. The renderer shows an error panel and does not draw a partial form. Storage can still hold the document.

Keywords:

- `$defs`
- `additionalItems`
- `anyOf`
- `contains`
- `contentEncoding`
- `contentMediaType`
- `dependentRequired`
- `dependentSchemas`
- `not`
- `oneOf`
- `patternProperties`
- `prefixItems`
- `unevaluatedItems`
- `unevaluatedProperties`

Widgets and file data:

- `data-url`
- `file`
- `files`

`format: data-url` is tier C as well.

## What plain rjsf shows

| Extension | In plain rjsf 6.11.0 |
| --- | --- |
| Sections and columns | One column, in ui:order. |
| Line-item grid, computed, totals | rjsf array field (one block per row, add/remove per ui:options); no totals. |
| Display types, colour rules | Normal input; read-only if the schema says readOnly. |
| money, switch widgets | Text input holding the decimal string, checkbox. |
| dataset-lookup widget | Plain text input holding the key. |
| visibleWhen | Field always visible; if/then required rule still enforced. |
| Submit-mode steps, drafts, paste/import | All sections on one page; no draft button. |
| x-loomtiq.messages | rjsf's own Ajv messages. |

## Tests

```bash
pnpm exec nx run schema-conformance:test --output-style=static
pnpm exec nx run schema-playground:e2e   # Playwright, including the rjsf browser check
```
