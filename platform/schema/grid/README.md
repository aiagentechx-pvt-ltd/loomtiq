# @loomtiq/schema-grid

Grid renderer for a Grid Layout validated by `@loomtiq/schema-core`. React 19 is a peer dependency. TanStack Table 9 holds the row model (sort, filter, pin, size, selection). TanStack Virtual windows rows above 100. A host renders rows and the grid designer as in [docs/getting-started.md](../docs/getting-started.md).

```tsx
import { ConfigProvider } from 'antd'
import { SchemaGrid, useArmedAction } from '@loomtiq/schema-grid'
import 'antd/dist/reset.css'
import '@loomtiq/schema-grid/grid.css'

<ConfigProvider theme={{ cssVar: { key: 'lmtq' } }}>
<SchemaGrid
  dataSchema={dataSchema}
  layout={layout}
  rows={rows}
  locale="en-GB"
  theme="light"
  hasMore={false}
  onRowOpen={(row, id) => {}}
  onSelectionChange={(ids) => {}}
  bulkActions={[{ id: 'approve', label: 'Approve', tone: 'accent', confirm: true }]}
  onAction={({ id, ids }) => {}}
/>
</ConfigProvider>
```

The root element is `.lmtq-root`. Layout styles live in `@layer lmtq` and read antd CSS variables. Wrap the grid in `ConfigProvider`. `theme="light"` or `theme="dark"` selects antd's algorithm and sets `data-theme` on the grid root.

Below a container width of 720px the grid renders the layout's `card` list. Without a `card` block the title is the first pinned column, and that column stays in the card body. Client mode sorts, filters, and searches the visible loaded rows. `hasMore` shows “Sorted and filtered within the N loaded rows” in client mode only. Server mode (`mode="server"`) does not reorder or filter; it calls `onQueryChange` with a `GridQuery`. Pass `total` for the row count. The grid does not count loaded rows. `views` are host-stored saved views. A view that fails `checkSavedView` is shown and not applied. A layout must set `rowKey`. A missing, empty, or duplicate key is an error, not an index.

Link cells become anchors only for absolute `http:` and `https:` URLs parsed with `URL`. Anything else, including `javascript:`, `data:`, `vbscript:`, and protocol-relative URLs, is plain text. Cell values are React text, never HTML.

`useArmedAction` lives in this package so `@loomtiq/schema-form` can import it (the form package depends on this one). The grid does not use the hook to decide anything. A first click or Enter arms the button, moves focus to it, and announces “Press Enter to confirm”. A second Enter or click confirms only after 400ms, and a repeating Enter does not. Blur or 5 seconds clears the hint.

```tsx
const armed = useArmedAction({ onConfirm })
<button type="button" {...armed.buttonProps}>Decide</button>
{armed.hint ? <span {...armed.hintProps}>{armed.hint}</span> : null}
```

A lookup column reads `source` and `valueColumn` from the Data Schema and `labelColumn` from the Grid Layout column. Pass `dataSources` to resolve labels with `getByKey` (at most 200 keys per call). Without `labelColumn`, the cell says "Lookup not configured".

`cellRenderers` paints a layout column by its `display` name. `textOf` on that function supplies the plain text used for sort and search. A display with no painter still says it is not available.

`features.search` hides the box (`false`), keeps the loaded-row search (`'loaded'`, the default), or emits the text through `onQueryChange` without filtering locally (`'host'`). `features.count: false` hides the server-mode count line. The loaded-row search keeps each row's text until the columns, the visible columns, `locale`, `toneFor`, `resolveVirtual`, `cellRenderers` or a lookup label change. On large lists, pass those functions with a stable identity.

A bulk action with `confirm: false` runs at once, unless its tone is `danger`, which still asks first. Omit `confirm` and it still asks first. `confirm` may be the confirm sentence. `bulkActions` may be a function of the selected ids and can set `disabled` and `reason`. Set `retry: true` on an action to offer Retry failed and Retry remaining after a failed run. Those buttons use the action returned for the retry ids, including the function form, and they stay hidden when that action is missing, disabled, or not marked `retry`. A retry that needs a confirm opens the same dialog before `onAction({ id, ids, retry })`.

`rowActions` adds per-row actions. The grid appends a trailing `$actions` column when the layout omits that virtual column. A layout column with pointer `$actions` places or hides it, and the grid designer lists it beside Select. Press `a` on the active cell to focus that row's actions. Below 720px the same actions open from an Actions menu. A `confirm` string asks first; without it the action runs at once. A disabled action shows `reason` as the tooltip and as `aria-describedby` text. Host labels, reasons, and confirm sentences render as text.

`renderRowDetail` adds a chevron column. Right expands the active row when it is collapsed. Left collapses it when it is expanded. Otherwise Left and Right move between columns. Pass `expandedIds` to control which rows are open. Omit it and the grid keeps that state. `onExpandedChange` reports the next ids. The detail is the next row in the grid, and its height is measured so a virtualized list of 1,000 rows keeps the detail with its parent.

The playground in [../playground](../playground) renders a review queue.

## Money and decimals

A column that points at a money or decimal field formats through `@loomtiq/money` and sorts with `compareDecimal`, so `"10.00"` sorts after `"9.00"`. A cell whose value is a JSON number shows "Amount is not a decimal string". `decimals` on a layout column applies to plain numbers only; a decimal column always shows its scale.

## Tests

```bash
pnpm exec nx run schema-grid:test --output-style=static
```

The run enforces the coverage thresholds in `vitest.config.ts`.
