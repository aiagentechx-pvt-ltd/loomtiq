# Embedding the schema packages

The schema packages are libraries. The host stores documents, registers data sources, and validates every submission on the server with `validateSubmission` or `checkEdits` plus `validateRecord`. The browser is not the authority.

Format 1 is released. Hosts pass documents as they are. There is no migration layer.

## React

Load the designer lazily so a reviewer bundle does not include it. Styles are stylesheets (`antd/dist/reset.css`, `form.css`, `grid.css`, `designer/style.css`). Wrap the tree in antd `ConfigProvider`. Do not inject a runtime `<style>` element.

```tsx
import { lazy, Suspense } from 'react'
import { ConfigProvider } from 'antd'
import 'antd/dist/reset.css'
import '@loomtiq/schema-form/form.css'
import '@loomtiq/schema-grid/grid.css'
import '@loomtiq/schema-designer/style.css'

const FormDesigner = lazy(() =>
  import('@loomtiq/schema-designer/form').then((mod) => ({ default: mod.FormDesigner })),
)

export function Editor({ revision, sources }) {
  return (
    <Suspense fallback={<div className="page-loading" />}>
      <ConfigProvider theme={{ cssVar: { key: 'lmtq' } }}>
      <FormDesigner
        key={revision.id}
        defaultValue={{ dataSchema: revision.dataSchema, uiSchema: revision.uiSchema }}
        schemaMode="free"
        theme="system"
        locale="en"
        dataSources={sources}
        onSave={async (doc) => {
          await saveDraft(doc)
        }}
      />
      </ConfigProvider>
    </Suspense>
  )
}
```

`GridDesigner` is `@loomtiq/schema-designer/grid`. `SchemaForm` and `SchemaGrid` are the renderer entries. Two designers can sit on one page. Pass `portalContainer` when the designer is inside a modal so menus stay in the dialog.

## Next.js

The designers are client-only. Importing them on the server does not throw, and the first render is a placeholder, but Next.js should skip server rendering:

```tsx
import dynamic from 'next/dynamic'

const FormDesigner = dynamic(() => import('@loomtiq/schema-designer/form').then((mod) => mod.FormDesigner), {
  ssr: false,
})
```

The same `ssr: false` pattern applies to `GridDesigner`. The form and grid renderers can render on the server. Their markup has no `style` attributes. Geometry is applied after mount.

## Strict CSP

Ajv compiles validators with generated code, which needs `unsafe-eval`. A page with `script-src 'self'` passes `engine="interpreter"` to `SchemaForm` and `FormDesigner`. The interpreter is eval-free and maps to the same `SchemaError` shape. The server keeps the default Ajv engine:

```ts
import { validateSubmission } from '@loomtiq/schema-core'

const errors = await validateSubmission({ dataSchema, uiSchema, record, regExp })
```

Pass the host's linear-time `regExp` on the server. The default `RegExp` is not linear-time.

## iframe

`@loomtiq/schema-designer/embed` is the cross-origin bridge. It works from any host language that can open an iframe. Messages are `lmtq:ready`, `lmtq:init`, `lmtq:change`, `lmtq:save`, `lmtq:saved`, `lmtq:lookup`, `lmtq:lookup-result`, `lmtq:submit`, and `lmtq:submitted`. Each one is `{ type, version: 1, id, payload }`.

Both sides send with an exact `http:` or `https:` origin. `"*"` is refused. Incoming messages are ignored unless `origin` is an exact allow-list entry and `source` is the expected window. Prefixes, substrings, and wildcard entries do not match. The payload is checked against a schema after its byte size. Unknown types, extra fields, and malformed lookup or submit bodies are ignored. Payloads are capped at 1 MB. Lookups are proxied because functions cannot cross the frame: the guest calls `search` and `getByKey`, and the host answers with `lmtq:lookup-result`.

```tsx
import { openHostBridge } from '@loomtiq/schema-designer/embed'

const bridge = openHostBridge(iframe, {
  targetOrigin: 'https://forms.example',
  allowOrigins: ['https://forms.example'],
  onMessage(message) {
    if (message.type === 'lmtq:ready') {
      bridge.send({
        type: 'lmtq:init',
        version: 1,
        id: 'init',
        payload: { role: 'form', engine: 'interpreter', dataSchema, uiSchema },
      })
    }
    if (message.type === 'lmtq:submit') store(message.payload.record)
  },
})
```

The guest page calls `openGuestBridge` or renders `EmbedGuest`. `allowOrigins` and `parentOrigin` come from static host config: a build-time constant, or an environment value baked in at build time such as `import.meta.env.VITE_LMTQ_PARENT_ORIGINS`. Do not read them from the query string or any other page input. A `parent` hint may choose which configured origin to answer, and only after `originAllowed` accepts it. If the hint is missing or not on that list, show an error and do not open the bridge. Do not fall back to the guest page's own origin. The example guest is `examples/host/src/embed-guest-page.tsx`.

Send `Content-Security-Policy: frame-ancestors` on the guest page with the same parents, so the browser refuses to frame it for anyone else.

The example host serves both halves at `/?view=embed` and `/?view=embed-guest`.

A custom element (`<lmtq-form-designer>`) is not part of this phase.

## Submit hooks

Anti-abuse stays on the host. `beforeSubmit` may return `{ token }` or `false`. `false` blocks the submit: `onSubmit` is not called and no `lmtq:submit` message is sent. `honeypot` renders one visually hidden field that is not a tab stop and not exposed to the accessibility tree. The host checks that value on the server. `onSubmit` receives `submitMeta` with `elapsedMs` and the draft id. lmtq does not ship a captcha vendor.

## Bundles

Grid, form, and designer are separate entries. The budget script is `node scripts/bundle-budget.mjs`. The designer chunk must stay within 150 kB minified and gzipped on top of form and grid, and it must be absent from renderer-only bundles. See the script output for the independent entry sizes. The example host is `examples/host` (edit form, submit form, grid, designers, embed, and the CSP page).
