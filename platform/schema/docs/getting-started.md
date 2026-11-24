# Getting started

This is the consumer guide for a host application. Deeper notes live in [embedding.md](embedding.md) and [server-mode.md](server-mode.md). The format reference is [core/FORMAT.md](../core/FORMAT.md).

The schema packages do not fetch, store, or decide permissions. The host does. Read-only fields are display-only in the browser. The server must reject a tampered value before it stores anything.

## Use the packages

The packages live in this repository as `platform/schema/*`. Import them by their `@loomtiq/schema-*` names. React 19, react-dom 19 and antd 6 are peer dependencies of the form, grid and designer. Core has no React dependency and no antd dependency. Money and decimal arithmetic come from `@loomtiq/money`.

```ts
import { validateSubmission } from '@loomtiq/schema-core'
import { SchemaForm } from '@loomtiq/schema-form'
import { SchemaGrid } from '@loomtiq/schema-grid'
import { FormDesigner } from '@loomtiq/schema-designer/form'

export { validateSubmission, SchemaForm, SchemaGrid, FormDesigner }
```

Stylesheets are separate entries: `@loomtiq/schema-form/form.css`, `@loomtiq/schema-grid/grid.css`, `@loomtiq/schema-core/tokens.css` and `@loomtiq/schema-designer/style.css`.

## Render a form

Load a stored Data Schema and UI Schema. `onSubmit` receives the record and metadata. Send that record to the host API. Do not treat the browser result as stored.

```tsx
import { ConfigProvider } from 'antd'
import { SchemaForm } from '@loomtiq/schema-form'
import 'antd/dist/reset.css'
import '@loomtiq/schema-form/form.css'

const dataSchema = {
  $schema: 'http://json-schema.org/draft-07/schema#',
  type: 'object',
  additionalProperties: false,
  properties: {
    title: { type: 'string', title: 'Title' },
  },
  required: ['title'],
}

export function ReviewForm({ record }: { record: { title: string } }) {
  return (
    <ConfigProvider theme={{ cssVar: { key: 'lmtq' } }}>
      <SchemaForm
        dataSchema={dataSchema}
        uiSchema={{}}
        mode="edit"
        value={record}
        before={record}
        label="Review"
        onSubmit={async (next, meta) => {
          await fetch('/api/records', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ record: next, contentHash: meta.contentHash }),
          })
        }}
      />
    </ConfigProvider>
  )
}
```

`mode="submit"` creates a record and omits `before`. `mode="edit"` compares the submission with `before`.

A line grid can save one row at a time. Put `lines: { rowKey, rowVersion }` on that field's `ui:loomtiq`, and pass `onLineCommit`. Both keys are optional. Omit `onLineCommit` and the grid stays as it is. `{ ok: false }` keeps that row's edits. `{ ok: true, row }` replaces the row. An annotation whose pointer is `/lines/3/batch_no` renders on that cell. Its text and source are plain text.

## Validate on the server

Call `validateSubmission` for a new record before storing it or starting work. An edit of an existing record is `checkEdits` against `before`, then `validateRecord`. A read-only field is accepted only when it is absent or equal to its schema default (S-2). Hiding the input is not enforcement.

Pass the host's linear-time `regExp`. The default JavaScript `RegExp` is not linear-time.

```ts
import { validateSubmission } from '@loomtiq/schema-core'

export async function acceptSubmission(input: {
  dataSchema: unknown
  uiSchema: unknown
  record: unknown
  regExp: (pattern: string, flags: string) => RegExp
}) {
  const errors = await validateSubmission({
    dataSchema: input.dataSchema,
    uiSchema: input.uiSchema,
    record: input.record,
    regExp: input.regExp,
  })
  if (errors.length > 0) return { ok: false as const, errors }
  return { ok: true as const }
}
```

## Form designer

Load `@loomtiq/schema-designer/form` with `React.lazy` so a reviewer bundle does not include it. `defaultValue` is the stored format-1 document (`dataSchema` and `uiSchema`). `onSave` receives that same pair. Save stays disabled while `validateDefinition` reports errors.

`schemaMode="free"` lets the author add and remove fields. `schemaMode="fixed"` blocks new fields and field removal. Constraints, read-only, and layout edits stay available. The toolbox, properties panel, toolbar, and import panels are antd controls. Drag-and-drop still uses `@dnd-kit`.

```tsx
import { lazy, Suspense, useState } from 'react'
import type { DesignerDoc } from '@loomtiq/schema-designer/form'
import 'antd/dist/reset.css'
import '@loomtiq/schema-form/form.css'
import '@loomtiq/schema-designer/style.css'

const FormDesigner = lazy(() =>
  import('@loomtiq/schema-designer/form').then((mod) => ({ default: mod.FormDesigner })),
)

const stored: DesignerDoc = {
  dataSchema: {
    $schema: 'http://json-schema.org/draft-07/schema#',
    type: 'object',
    additionalProperties: false,
    properties: { title: { type: 'string', title: 'Title' } },
    'x-loomtiq': { version: 1 },
  },
  uiSchema: { 'ui:loomtiq': { version: 1 } },
}

export function AdminEditor({ schemaMode }: { schemaMode: 'free' | 'fixed' }) {
  const [doc, setDoc] = useState(stored)
  return (
    <Suspense fallback={<p>Loading designer</p>}>
      <FormDesigner
        defaultValue={doc}
        schemaMode={schemaMode}
        onChange={(next) => setDoc(next)}
        onSave={async (next) => {
          await fetch('/api/forms', {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(next),
          })
        }}
      />
    </Suspense>
  )
}
```

In Next.js, load the designer with `dynamic(() => import('@loomtiq/schema-designer/form'), { ssr: false })`. The same pattern applies to the grid designer.

## Grid

`SchemaGrid` renders a Grid Layout. In server mode pass `total` from the host and handle `onQueryChange`. The grid does not count or reorder loaded rows in that mode. Run `checkGridQuery` on the server before translating the query. See [server-mode.md](server-mode.md).

`features.search` can hide the search box or emit the text through `onQueryChange` without filtering the loaded rows. `features.count: false` hides the server-mode count line.

`rowActions` adds a trailing `$actions` column unless the layout already places or hides that virtual column. Press `a` on the active cell to focus that row's actions. A `confirm` string asks first. A disabled action shows its `reason`. `renderRowDetail` adds a chevron. Right expands the active row and Left collapses it. Omit `expandedIds` and the grid keeps the open rows. Pass `expandedIds` when the host owns them. `onExpandedChange` receives the next list.

`GridDesigner` edits `{ dataSchema, gridLayout }`. It is a separate entry, `@loomtiq/schema-designer/grid`.

```tsx
import { lazy, Suspense } from 'react'
import { SchemaGrid, type GridQuery } from '@loomtiq/schema-grid'
import type { GridDesignerDoc } from '@loomtiq/schema-designer/grid'
import 'antd/dist/reset.css'
import '@loomtiq/schema-grid/grid.css'
import '@loomtiq/schema-designer/style.css'

const dataSchema: Record<string, unknown> = {
  type: 'object',
  additionalProperties: false,
  properties: {
    id: { type: 'string' },
    title: { type: 'string', title: 'Title' },
  },
}

const gridLayout: Record<string, unknown> = {
  schemaVersion: 1,
  kind: 'grid',
  id: 'reviews',
  rowKey: '/id',
  columns: [
    { id: 'c_id', pointer: '/id', label: 'Id' },
    { id: 'c_title', pointer: '/title', label: 'Title', sortable: true },
  ],
}

const gridDoc: GridDesignerDoc = { dataSchema, gridLayout }

const GridDesigner = lazy(() =>
  import('@loomtiq/schema-designer/grid').then((mod) => ({ default: mod.GridDesigner })),
)

export function ReviewGrid({ rows, onQuery }: { rows: Record<string, unknown>[]; onQuery: (query: GridQuery) => void }) {
  return <SchemaGrid dataSchema={dataSchema} layout={gridLayout} rows={rows} mode="server" total={120} onQueryChange={onQuery} />
}

export function GridAdmin() {
  return (
    <Suspense fallback={<p>Loading grid designer</p>}>
      <GridDesigner
        defaultValue={gridDoc}
        schemaMode="fixed"
        onSave={async (doc) => {
          await fetch('/api/grids', {
            method: 'PUT',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(doc),
          })
        }}
      />
    </Suspense>
  )
}
```

## Lookups

A lookup stores the key. The host passes an `SchemaDataSource`. The Data Schema holds `x-loomtiq.lookup`. The UI Schema holds `widget: "dataset-lookup"` inside `ui:loomtiq`, including `labelColumn`. Without `labelColumn`, the cell says "Lookup not configured".

A SQL source may use a column name in the statement only after that name is on its own column list. Any other filter column fails closed. Bind the value. Do not concatenate the value or an unchecked column name. The example host's `examples/host/server/sql-source.ts` is the same rule on `node:sqlite`.

```tsx
import { SchemaForm } from '@loomtiq/schema-form'
import type { DataSourceColumn, SchemaDataSource } from '@loomtiq/schema-core'
import 'antd/dist/reset.css'
import '@loomtiq/schema-form/form.css'

const columns: DataSourceColumn[] = [
  { name: 'code', label: 'Code', key: true, type: 'string' },
  { name: 'name', label: 'Name', type: 'string', searchable: true },
  { name: 'country', label: 'Country', type: 'string' },
]

export function sqlSupplierSource(db: {
  all(sql: string, params: readonly (string | number)[]): readonly Record<string, unknown>[]
}): SchemaDataSource {
  return {
    id: 'suppliers',
    label: 'Suppliers',
    async listColumns() {
      return columns.map((column) => ({ ...column }))
    },
    async search(query, filters, paging) {
      const text = query.trim()
      if (text === '') return { rows: [], minQueryLength: 1 }
      const where = ['(name LIKE ? OR code LIKE ?)']
      const params: Array<string | number> = [`%${text}%`, `%${text}%`]
      for (const filter of filters) {
        if (!columns.some((column) => column.name === filter.column)) {
          throw new Error(`Unknown filter column "${filter.column}"`)
        }
        where.push(`${filter.column} = ?`)
        params.push(String(filter.value))
      }
      params.push(paging.limit)
      const found = db.all(`SELECT code, name, country FROM suppliers WHERE ${where.join(' AND ')} ORDER BY code LIMIT ?`, params)
      return {
        rows: found.map((row) => ({
          key: String(row.code),
          values: { code: String(row.code), name: String(row.name), country: String(row.country) },
        })),
        minQueryLength: 1,
      }
    },
    async getByKey(keys, opts) {
      if (!columns.some((column) => column.name === opts.valueColumn)) return []
      const list = keys.slice(0, 200).map((key) => String(key))
      if (list.length === 0) return []
      const marks = list.map(() => '?').join(', ')
      const found = db.all(`SELECT code, name, country FROM suppliers WHERE ${opts.valueColumn} IN (${marks})`, list)
      return found.map((row) => ({
        key: String(row.code),
        values: { code: String(row.code), name: String(row.name), country: String(row.country) },
      }))
    },
  }
}

export function SupplierForm({ source }: { source: SchemaDataSource }) {
  return (
    <SchemaForm
      dataSchema={{
        type: 'object',
        additionalProperties: false,
        properties: {
          supplierId: {
            type: 'string',
            title: 'Supplier',
            'x-loomtiq': { lookup: { source: 'suppliers', valueColumn: 'code' } },
          },
        },
      }}
      uiSchema={{
        supplierId: {
          'ui:loomtiq': {
            widget: 'dataset-lookup',
            source: 'suppliers',
            valueColumn: 'code',
            labelColumn: 'name',
          },
        },
      }}
      dataSources={[source]}
      mode="submit"
      label="Supplier"
      onSubmit={async (record) => {
        await fetch('/api/suppliers', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(record),
        })
      }}
    />
  )
}
```

The host still runs `validateSubmission` on that body before it stores the record.

## Embed in an iframe

Allow-lists are static. A build-time constant, or an environment value baked in at build time, is fine. Do not read the parent origin from the query string or any other page input. `"*"` is refused. Incoming messages must match an exact origin and `event.source`.

Send `Content-Security-Policy: frame-ancestors` on the guest with the same parents. The example below allows only `https://admin.example.com` to frame `https://forms.example.com`.

Browser checks are only a convenience for the user. The server call is the gate. On `lmtq:submit`, the host page posts the record, `definitionId`, `revision`, and `contentHash` to its API, then sends that response back as `lmtq:submitted`.

```tsx
import { useEffect, useRef } from 'react'
import { originAllowed } from '@loomtiq/schema-core'
import { EmbedGuest, openHostBridge } from '@loomtiq/schema-designer/embed'

const PARENTS = ['https://admin.example.com'] as const
const GUEST_ORIGIN = 'https://forms.example.com'

interface SubmissionVerdict {
  ok: boolean
  errors?: { pointer: string; keyword: string; message: string }[]
}

export function HostFrame({ dataSchema, uiSchema }: { dataSchema: Record<string, unknown>; uiSchema: Record<string, unknown> }) {
  const ref = useRef<HTMLIFrameElement>(null)
  useEffect(() => {
    const iframe = ref.current
    if (!iframe) return
    const bridge = openHostBridge(iframe, {
      targetOrigin: GUEST_ORIGIN,
      allowOrigins: [GUEST_ORIGIN],
      onMessage(message) {
        if (message.type === 'lmtq:ready') {
          bridge.send({
            type: 'lmtq:init',
            version: 1,
            id: 'init-1',
            payload: { role: 'form', engine: 'interpreter', dataSchema, uiSchema },
          })
        }
        if (message.type !== 'lmtq:submit') return
        const submitted = message.payload
        void fetch('/api/submissions', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            record: submitted.record,
            definitionId: submitted.definitionId,
            revision: submitted.revision,
            contentHash: submitted.contentHash,
          }),
        }).then(async (response) => {
          const verdict = (await response.json()) as SubmissionVerdict
          bridge.send({
            type: 'lmtq:submitted',
            version: 1,
            id: 'done-1',
            payload: verdict.ok ? { ok: true } : { ok: false, errors: verdict.errors ?? [] },
          })
        })
      },
    })
    return () => bridge.dispose()
  }, [dataSchema, uiSchema])
  return <iframe ref={ref} title="Form" src={`${GUEST_ORIGIN}/guest`} />
}

export function GuestPage() {
  const parent = PARENTS[0]
  if (!originAllowed(parent, PARENTS)) return <p>This page cannot be embedded.</p>
  return <EmbedGuest parentOrigin={parent} allowOrigins={PARENTS} />
}
```

The API handler loads the stored definition for that id and revision, refuses a `contentHash` that does not match, then runs `validateSubmission` with the host's linear-time `regExp`. It stores the record only when that returns no errors. This is the same gate as `acceptSubmission`.

```ts
import { contentHash, validateSubmission } from '@loomtiq/schema-core'

interface StoredDefinition {
  id: string
  revision: number
  dataSchema: unknown
  uiSchema: unknown
}

export async function acceptEmbeddedSubmission(
  input: { record: unknown; definitionId: string; revision: number; contentHash: string },
  regExp: (pattern: string, flags: string) => RegExp,
  loadDefinition: (id: string, revision: number) => Promise<StoredDefinition | undefined>,
  store: (record: unknown) => Promise<void>,
) {
  const definition = await loadDefinition(input.definitionId, input.revision)
  const hash = definition === undefined ? '' : contentHash({ dataSchema: definition.dataSchema, uiSchema: definition.uiSchema })
  if (definition === undefined || hash !== input.contentHash) {
    return { ok: false as const, errors: [{ pointer: '', keyword: 'revision', message: 'Form has changed, reload' }] }
  }
  const errors = await validateSubmission({
    dataSchema: definition.dataSchema,
    uiSchema: definition.uiSchema,
    record: input.record,
    regExp,
  })
  if (errors.length > 0) {
    return {
      ok: false as const,
      errors: errors.map((error) => ({ pointer: error.pointer, keyword: error.keyword, message: error.message })),
    }
  }
  await store(input.record)
  return { ok: true as const }
}
```

The guest response also needs this header:

```text
Content-Security-Policy: frame-ancestors https://admin.example.com
```

## Theming

Wrap the renderers in antd `ConfigProvider` and import `antd/dist/reset.css` plus the package stylesheet (`form.css`, `grid.css`, or `designer/style.css`). Colours come from antd's theme (`theme.useToken()` and antd CSS variables). The stylesheets define no private palette variables. `theme="light"` or `theme="dark"` on a form, grid, or designer still selects antd's default or dark algorithm for that tree.

antd keys its CSS variables by `cssVar.key`, and two themes that share a key overwrite each other. The renderers use `lmtq` for light and `lmtq-dark` for dark. Give a host theme that differs from those its own key.

antd draws inputs, buttons, and pickers. react-hook-form still owns form state and validation. Do not wrap the renderers in antd `Form`.

`classPrefix` is for the designers. `classPrefix="host"` adds `host-root` next to `lmtq-root`. Inner classes stay `lmtq-`. A prefix that is not a short lowercase token is ignored and the designer shows a warning.

```tsx
import { ConfigProvider, theme } from 'antd'
import { SchemaForm } from '@loomtiq/schema-form'
import { FormDesigner } from '@loomtiq/schema-designer/form'
import 'antd/dist/reset.css'
import '@loomtiq/schema-form/form.css'
import '@loomtiq/schema-designer/style.css'

const doc = {
  dataSchema: { type: 'object', additionalProperties: false, properties: {} } as Record<string, unknown>,
  uiSchema: {} as Record<string, unknown>,
}

export function Themed(props: { dataSchema: unknown; uiSchema: unknown }) {
  return (
    <ConfigProvider theme={{ algorithm: theme.darkAlgorithm, cssVar: { key: 'lmtq-dark' } }}>
      <SchemaForm dataSchema={props.dataSchema} uiSchema={props.uiSchema} theme="dark" label="Record" onSubmit={() => undefined} />
      <FormDesigner classPrefix="host" theme="dark" defaultValue={doc} />
    </ConfigProvider>
  )
}
```

The renderers do not emit `style` attributes from `renderToString`. antd `Select`, `Slider`, and `ColorPicker` mount after the first paint for that reason. Their closed server markup is the native control.

## Money and decimals

A money or quantity field is a decimal string. The Data Schema declares it with a canonical pattern and a scale in `x-loomtiq`. `decimalPattern(scale)` builds the pattern. The form shows a text input, keeps what was typed, and rejects a value with more places than the scale instead of rounding it.

```ts
import { decimalPattern, validateSubmission } from '@loomtiq/schema-core'

const dataSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['total'],
  properties: {
    total: {
      type: 'string',
      title: 'Total',
      pattern: decimalPattern(2),
      'x-loomtiq': { type: 'money', currency: 'USD', scale: 2 },
    },
  },
}

export async function check(record: unknown) {
  // 12.50 passes. 12.505 and the JSON number 12.5 are rejected.
  return validateSubmission({ dataSchema, uiSchema: {}, record })
}
```

A zod 4 contract becomes a Data Schema with `dataSchemaFromZod`. Declare money with `moneyString` and quantities with `decimalString`, so the schema and the contract agree on the scale. See [core/README.md](../core/README.md).

## Format stability

Format 1 is frozen. Documents may add optional keys. Keys are not removed or redefined, and there is no migration layer. `FORMAT_RELEASED` in `@loomtiq/schema-core` is `true`.

What is not built yet is listed in [../README.md](../README.md).
