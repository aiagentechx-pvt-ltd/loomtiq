# @loomtiq/schema-designer

Embeddable form and grid designers. The form designer edits a Data Schema and a UI Schema and previews them with `@loomtiq/schema-form`. The grid designer edits a Data Schema and a Grid Layout and previews them with `@loomtiq/schema-grid`. Install, `schemaMode`, iframe embedding, and `classPrefix` are in [docs/getting-started.md](../docs/getting-started.md).

```tsx
import { lazy, Suspense } from 'react'
import { ConfigProvider } from 'antd'
import 'antd/dist/reset.css'
import '@loomtiq/schema-form/form.css'
import '@loomtiq/schema-designer/style.css'

const FormDesigner = lazy(() => import('@loomtiq/schema-designer/form').then((mod) => ({ default: mod.FormDesigner })))

export function Editor({ revision }) {
  return (
    <Suspense fallback={<div className="page-loading" />}>
      <ConfigProvider theme={{ cssVar: { key: 'lmtq' } }}>
      <FormDesigner
        key={revision.id}
        defaultValue={{ dataSchema: revision.dataSchema, uiSchema: revision.uiSchema }}
        schemaMode="free"
        theme="system"
        locale="en"
        onSave={async (doc) => {
          await saveDraft(doc)
        }}
      />
      </ConfigProvider>
    </Suspense>
  )
}
```

The components are client-only. Importing them on the server does not throw. The first render is a placeholder with no `style` attributes, and the editor appears after mount. In Next.js load a designer with `dynamic(() => import('@loomtiq/schema-designer/form'), { ssr: false })` or `dynamic(() => import('@loomtiq/schema-designer/grid'), { ssr: false })`.

`@loomtiq/schema-designer/embed` is the iframe bridge (`openHostBridge`, `openGuestBridge`, `EmbedGuest`). Pass `engine="interpreter"` through to the preview when the host CSP is `script-src 'self'`. The embedding guide is `docs/embedding.md`.

```tsx
const GridDesigner = lazy(() => import('@loomtiq/schema-designer/grid').then((mod) => ({ default: mod.GridDesigner })))
```

`GridDesigner` `onChange` and `onSave` receive `{ dataSchema, gridLayout }`. A lookup column shows a label only when that column sets `labelColumn`. Without it, the preview says "Lookup not configured".

The form designer's `onChange` and `onSave` receive `{ dataSchema, uiSchema, gridLayouts? }` plus the validation state. `onChange` is debounced by 200 ms. Save stays disabled while `validateDefinition` reports errors. `mode="readOnly"` keeps selection, problems, and preview. `mode="preview"` shows only the live renderer. The grid designer uses the same modes.

`schemaMode="fixed"` blocks new fields and Data Schema field removal. Constraints, read-only, and layout edits (sections, columns, field order, labels) stay editable.

Format 1 is released. `@loomtiq/schema-core` exports `FORMAT_VERSION` and `FORMAT_RELEASED`. This package does not migrate older drafts; a document without `x-loomtiq` or `ui:loomtiq` is still version 1.

Layout styles are `@layer lmtq` under `.lmtq-root` and read antd CSS variables. Wrap the designer in `ConfigProvider`. `theme` on the designer root selects antd's light or dark algorithm. Pass `portalContainer` so menus stay inside a modal. `classPrefix` adds `<prefix>-root` on that same root and leaves `lmtq-root` and the inner `lmtq-` classes in place.

Palette field types, widgets, and display types use names that match `^[a-z][A-Za-z0-9]{1,39}$` and do not shadow built-ins. Widget options are a list of `{ name, label, type }` fields, not a Zod schema.

Drag and drop uses `@dnd-kit/core` and `@dnd-kit/sortable`, including the keyboard sensor. Every move also has Move up, Move down, and Move to section. Shortcuts are listened for on the designer root, not on `document`.

## Tests

```bash
pnpm exec nx run schema-designer:test --output-style=static
```

The run enforces the coverage thresholds in `vitest.config.ts`.
