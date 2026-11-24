# Server mode, saved views, and input sheets

Format 1 is unchanged. Saved views and grid queries are host state. They are not keys on the Grid Layout.

## Grid query

`checkGridQuery(layout, query)` in `@loomtiq/schema-core` checks a `GridQuery` before a host translates it. Run it on the server. If it returns any error, do not run the query.

- Sort is accepted only when a layout column with that exact pointer has `sortable: true`.
- Filter is accepted only when a layout column with that exact pointer has `filterable: true`.
- A pointer that is not a column pointer is rejected. Map the pointer through that allow-list. Do not concatenate it into SQL. Bind filter values as data.
- `q` is at most 200 characters. The host chooses which columns it searches.
- `__proto__`, `constructor`, and `prototype` are rejected at every depth, and the error names the key.
- Byte size is decided before the query is walked. The ceiling is the record limit (2 MB) unless the host passes `maxBytes`.

`GridQuery` operators are `eq`, `ne`, `in`, `contains`, `lt`, `lte`, `gt`, `gte`, `before`, `after`, `empty`, and `filled`. `empty` and `filled` reject a value. `in` takes 1 to 50 text, number, or boolean values. Other operators take one text, number, or boolean value.

## Counts

In `mode="server"` the grid does not sort or filter the loaded rows. Pass `total` from the host. The status text uses that number. It does not use `rows.length`. Omit `total` and the status says the host did not provide a count. `totalIsEstimate` renders “About N rows”.

## Saved views

A view is `{ id, name, scope, query, columns? }`. `query` is a grid query without `page`. `scope` is `shared` or `personal`. The host stores views. Pass them as `views`. `checkSavedView` rejects a view whose query or column ids are not in the layout. The grid shows that error and does not change sort, filters, or columns.

`columns.order` must list every layout column id once. `hidden` and `width` may name only those ids. Widths are integers from 60 to 480.

`onSaveView` receives the current query without `page`, plus column order, hidden ids, and widths. Client mode does not apply a view whose filters are not `contains`.

## Input sheets

In submit mode, a line-item grid accepts a tab-separated paste and a CSV file read in the browser. The file is not uploaded. Rows are checked with `validateSubmission` before they are added. If any row fails, nothing is added and the errors are listed. Confirming a valid sheet appends every row.

A value that looks like a spreadsheet formula stays text. A JSON number, including a leading minus, is parsed as a number in a plain number column. A money or decimal column keeps the text exactly as pasted, so no digit is rounded or reformatted: `-12.50` is a value, `1.239` in a scale-2 column is rejected, and `-1+1`, `=1+1`, `1e2` and `1,234.50` stay text and are rejected by the field pattern. Text is not trimmed. An unknown header is kept on the row and then rejected by validation, so the value is not dropped silently. A read-only cell that differs from its default is rejected here and again by `validateSubmission` on the server.
