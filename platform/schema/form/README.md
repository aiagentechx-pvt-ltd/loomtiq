# @loomtiq/schema-form

Form renderer for one record. It reads a JSON Schema draft-07 Data Schema and an rjsf UI Schema, including `ui:loomtiq` sections, and edits the record with react-hook-form. `@loomtiq/schema-grid` supplies `useArmedAction` and `safeHttpUrl`. `@loomtiq/schema-core` validates.

A host renders a form as in [docs/getting-started.md](../docs/getting-started.md). Pass `dataSources` for a `dataset-lookup` field. The widget stores the key. Without a matching source, or without `labelColumn`, the field says "Lookup not configured".

## Server authority

Read-only fields are display-only in the browser. The host server must call `validateSubmission` (create) or `checkEdits` then `validateRecord` (edit) before it stores anything. Hiding or disabling an input is not enforcement.

## Use

```tsx
import { ConfigProvider } from 'antd'
import { SchemaForm, browserErrors } from '@loomtiq/schema-form'
import 'antd/dist/reset.css'
import '@loomtiq/schema-form/form.css'

<ConfigProvider theme={{ cssVar: { key: 'lmtq' } }}>
  <SchemaForm
    dataSchema={dataSchema}
    uiSchema={uiSchema}
    mode="edit"
    value={record}
    before={record}
    onSubmit={(next, meta) => save(next, meta)}
  />
</ConfigProvider>
```

`browserErrors` in `mode="submit"` returns the same `SchemaError[]` as `validateSubmission` for the record it is given. Edit mode runs `checkEdits` against `before`, then the compiled validator. Pass `regExp` when the host has a linear-time regex engine. Pass `engine="interpreter"` when the page CSP is `script-src 'self'`.

In submit mode, a line-item grid can take a tab-separated paste or a CSV file read in the browser. The file is not uploaded. Rows are checked before they are added. A sheet with an error adds nothing. Formula-like values stay text, and money and decimal cells stay text as pasted. A value with more places than the scale is rejected, not rounded. `previewSheet` is the same check without the form.

A line field may set `ui:loomtiq.lines` to `{ rowKey, rowVersion }`. Both pointers are optional. When `onLineCommit` is passed, each row has Save and Discard and shows edited, saving, saved, or failed. A failed save keeps that row's edits and shows `message` on the row and `errors` on its cells. `{ ok: true, row }` replaces that row. Without `onLineCommit`, the line grid is unchanged.

`annotations` whose pointer is a line cell, such as `/lines/3/batch_no`, render on that cell: an icon, the optional `source`, and the text. `tone` is `info`, `warn`, or `error`. Text and source are plain text. `ref` is not rendered. `onAnnotationActivate` receives the annotation when the user activates it. The cell control points at the note with `aria-describedby`.

`beforeSubmit` returning `false` blocks the submit, so `onSubmit` is not called. `honeypot` adds one visually hidden field that is not a tab stop and is hidden from the accessibility tree. The host checks that value on the server.

`actions` with `destructive: true` use `useArmedAction`: the first key or click arms, Enter confirms, and the hint clears on blur or after 5 seconds. The primary Submit button submits on one press and ignores a second press while the request is pending.

Styles use `lmtq-` classes and antd CSS variables, scoped under `.lmtq-root` inside `@layer lmtq`. Set `theme` to `light` or `dark` on the form root only.

A required field that shows a label gets a visible `*` that screen readers skip, its control gets `aria-required="true"` (not the switch, not read-only fields), and the form prints one line, "Required fields are marked with *", above the fields when at least one visible field is required.

## Money and decimals

A field declared as money or decimal (see [core/README.md](../core/README.md)) is a text input. The typed text is the value, and the control never converts it to a number. Line totals and computed columns multiply and add through `@loomtiq/money`, rounding half up once at the largest scale of the operands. The read-only display uses `formatMoney` and `formatDecimal`. A stored JSON number in a decimal field shows its text and fails validation with "Must be a decimal string, not a number".

## Tests

```bash
pnpm exec nx run schema-form:test --output-style=static
```

The run enforces the coverage thresholds in `vitest.config.ts`.
