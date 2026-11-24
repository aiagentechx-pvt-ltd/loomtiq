# @loomtiq/schema-core

Isomorphic document model for the schema packages. Node 24 and browsers. No React and no DOM. The only runtime imports are ajv, ajv-formats, zod and `@loomtiq/money`.

- zod schemas for `x-loomtiq`, `ui:loomtiq`, and Grid Layout
- rjsf 6.11.0 profile check (tiers A, B, and C). Tier lists and what plain rjsf shows are generated in the conformance package README from those sets.
- `validateDefinition`, `compileDataSchema`, `validateRecord`, `checkEdits`, `validateSubmission`, `validateLookups`
- `SchemaDataSource` and `SchemaLookupResolver` types. Hosts implement them; this package does not fetch.
- `canonicalJson` and `contentHash`
- a layout-only stylesheet at `@loomtiq/schema-core/tokens.css`. It defines no colour; hosts theme through antd `ConfigProvider`
- `dataSchemaFromZod`, `moneyString` and `decimalString`, which turn a zod 4 contract into a Data Schema the renderers accept (see below)

The format reference is [FORMAT.md](FORMAT.md), generated from the schemas. Hosts call `validateSubmission` as shown in [docs/getting-started.md](../docs/getting-started.md).

```ts
import { compileDataSchema, validateRecord, validateDefinition } from '@loomtiq/schema-core'
```

Server validation of a new record:

```ts
const errors = await validateSubmission({ dataSchema, uiSchema, record })
```

An edit of an existing record is `checkEdits`, then `validateRecord` on a schema compiled with `compileDataSchema`. If `checkEdits` returns errors, schema validation does not run.

`compileDataSchema` and `validateSubmission` accept a `regExp` option: `(pattern, flags) => RegExp`. Servers should pass a linear-time engine (S-5). The default is JavaScript `RegExp`, which is not linear-time. Pass the same function each time: the validator cache is keyed by that function object, so a fresh function on every call misses the cache (S-7).

`engine: "interpreter"` compiles an eval-free validator for browsers whose CSP is `script-src 'self'`. It does not call Ajv. The server keeps the default Ajv engine. Unknown engine names throw.

`acceptBridgeData`, `receiveBridgeMessage`, and `postBridgeMessage` check iframe messages. `"*"` is not a target origin. The host helper is `@loomtiq/schema-designer/embed`.

`checkGridQuery(layout, query)` rejects sort and filter on columns the layout does not mark `sortable` or `filterable`, and rejects any other pointer. Call it before translating a query. `checkSavedView` checks a saved view, which is host state and not part of the Grid Layout. Byte size is decided before the walk. Details are in `docs/server-mode.md`.

## Money and decimals

Money, quantities, rates and every other exact decimal are decimal strings, never JSON numbers (technical plan D14). The Data Schema declares the field as a string with a canonical pattern, and `x-loomtiq` names the kind and the scale:

```json
{
  "type": "string",
  "pattern": "^-?(0|[1-9][0-9]*)(\.[0-9]{1,2})?$",
  "x-loomtiq": { "type": "money", "currency": "USD", "scale": 2 }
}
```

`decimalPattern(scale, signed)` builds that pattern, `isDecimalText` tests a value, and `decimalSpecOf` reads the declaration. `validateDefinition` and `compileDataSchema` reject a money or decimal field that is a number, has another pattern, carries `minimum`, `maximum`, `exclusiveMinimum`, `exclusiveMaximum` or `multipleOf`, or whose scale does not match a fixed currency. A value with more places than the scale fails the pattern and is never rounded. A JSON number where a decimal string is required fails the `type` check. The field kinds and codes are in [FORMAT.md](FORMAT.md).

## Contracts

`dataSchemaFromZod(schema, { io })` uses zod's own JSON Schema export with the draft-07 target and returns `{ dataSchema, tier, warnings }`. The result passes `validateDefinition`, or the call throws `ContractBridgeError` with the problems. Objects are closed with `additionalProperties: false`. Declare money with `moneyString({ scale, currency | currencyPointer })` and other exact decimals with `decimalString({ scale })`. A plain string whose pattern is exactly `decimalPattern(scale)` is also read as a decimal. `io: 'input'` (the default) describes what a form submits, so a field with a default is optional; `io: 'output'` describes the parsed value.

```ts
import { z } from 'zod'
import { dataSchemaFromZod, decimalString, moneyString } from '@loomtiq/schema-core'

const order = z.object({
  number: z.string().min(1),
  total: moneyString({ scale: 2, currency: 'USD' }),
  weight: decimalString({ scale: 3, signed: false }),
})
const { dataSchema } = dataSchemaFromZod(order)
```

The package turns zod's JIT off (`z.config({ jitless: true })`) when it loads, because a strict content security policy reports the probe. The setting is global to the zod instance in the process, so a server that imports this package also runs its own zod schemas without code generation.

## Tests

```bash
pnpm exec nx run schema-core:test --output-style=static
```

The run enforces the coverage thresholds in `vitest.config.ts`.
