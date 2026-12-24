# platform/migration

The core of the customer data import toolkit (technical plan D33). Framework-free TypeScript: no NestJS, no ORM, no queues or timers. Persistence and the final write sit behind ports, so a host wires it to the database, the write pipeline and a durable workflow.

```bash
pnpm exec nx run platform-migration:test --output-style=static
```

## The flow

upload, map, validate, dry run, commit, reconcile.

```ts
import {
  parseCsv, createXlsxParser, applyMapping, validateImport, stageImport,
  commitBatch, commitAll, orderJobsForCommit, reconcileJob,
} from '@loomtiq/migration';

// 1. Upload: parse the file. Declare its formats; nothing is guessed.
const table = parseCsv(bytes, { delimiter: ';' });            // or await createXlsxParser().parse(bytes)
const fileSpec = { dateFormat: 'DD/MM/YYYY', decimalSeparator: ',' } as const;

// 2. Map: a saved MappingDefinition per source system and entity (MappingRepository).
// 3 and 4. Validate and dry run: nothing is written, the report says what to clean.
const { report } = await validateImport({ tenantId, table, mapping, fields, fileSpec, validation }, lookup);

// Keep the rows in the toolkit's staging area (this also registers the job).
await stageImport({ jobs, rows, lookup }, { ...input, jobId, entity, sourceSystem, fileName });

// 5. Commit in dependency order, in batches. Call per workflow step, or use commitAll.
for (const { jobId } of orderJobsForCommit(plannedJobs)) {
  await commitAll({ jobs, rows, crosswalk, commitRow }, { tenantId, jobId });
}

// 6. Reconcile counts and exact control totals.
await reconcileJob(rows, tenantId, jobId, [{ name: 'Opening stock', field: 'openingQty', expected: '460.5' }]);
```

## Rules built in

- **Dates.** The file declares one format (`YYYY-MM-DD`, `DD/MM/YYYY`, `MM/DD/YYYY`, `DD-MM-YYYY`, `DD.MM.YYYY`, `YYYYMMDD`, two-digit-year forms, or `serial`). A value that does not fit, or is not a real calendar date, is rejected with its row and column. A number that looks like a spreadsheet serial under a text format is rejected. Two-digit years need `twoDigitYearPivot`. Serial dates use the Excel 1900 system (a number never counts from 1904; serial 60 is rejected). Native spreadsheet dates are accepted at midnight only. A native date before 1900-01-01 is rejected: it is almost always a 0, or a formula giving 0 or `false`, in a cell with a date format, such as `=C2` on an empty `C2`. A cell showing 1 Jan 1900 is rejected too, because the reader is one day off before 1 Mar 1900. Workbooks with the 1904 date system are read as shown, also when LibreOffice saved them. In such a workbook a 0 is rejected in the same way. A cell showing 1 Jan 1904 is rejected too, because it is stored as that same 0.
- **Decimals.** The file declares `.` or `,` as the separator. The other character is accepted only as proper grouping (`1,234,567` or `12,34,567`). More decimals than the field's `scale` are rejected, never rounded; trailing zeros are fine. Numbers stay strings (`@loomtiq/decimal`).
- **Mapping.** `MappingDefinition` maps source headers to target fields with value translations (`A` to `active`), defaults and required fields. A value with no translation is an error, so dead codes surface.
- **Suggestions.** `MappingSuggester` is a port. `createNameSimilaritySuggester()` pairs headers with field names and labels by name similarity and gives a confidence per field. It calls no model.
- **Validation.** The caller's zod schema runs on every mapped row, then duplicate detection on `keyOf` and reference checks through `ReferenceLookup`.
- **Commit.** `commitBatch` sends rows in row order through the caller's `commitRow`, with the idempotency key `<jobId>:<rowNumber>`. A row is marked `committing` before it is sent and `committed` after. Committed rows are never selected again. After a crash, a row left `committing` is sent once more with the same key, so `commitRow` (the write pipeline) must treat the key as idempotent. A throw marks the row `failed` and the batch continues; `retryFailed` tries failed rows again. Jobs with invalid rows are refused unless `allowPartial` is set. A legacy key that an earlier job already imported fails the row instead of creating a second record.
- **Crosswalk.** Every committed row with a legacy key writes `(entity, legacy key) to new id`. `resolveLegacyKeys` and `crosswalkLookup` let a later import use it.
- **Reconciliation.** Row counts by status, plus control totals added as exact decimals, compared between all source rows and committed rows, and optionally with a total from the legacy system.

## Safe CSV and spreadsheet exports

Every CSV or spreadsheet export in the platform writes text through this package (technical plan D40), so a cell a spreadsheet would run as a formula opens as text.

```ts
import { dryRunReportCsv, neutralizeFormula, toCsv } from '@loomtiq/migration';

const errorReport = dryRunReportCsv(report);                       // Row, Field, Source column, Code, Message
const csv = toCsv(['Code', 'Name'], [['G-01', '=1+1']], { delimiter: ';' }); // G-01;'=1+1
sheet.getCell('A1').value = neutralizeFormula(text);              // spreadsheet writers
```

- `isFormulaLike(text)` is true when the text starts with `=` or `@`, a tab or a carriage return, or with `+` or `-` followed by formula syntax (a call, a range, a pipe, a cell reference). Leading whitespace, zero-width characters and a BOM are skipped first, and full-width `＝ ＋ － ＠` count as their ASCII forms. Plain signed numbers (`-12.50`, `+3%`) and bullet text (`- Large boxes`) are not formulas.
- `neutralizeFormula(text)` prefixes `'` to formula-like text. Applying it again changes nothing.
- `csvCell` and `toCsv` neutralize text cells and header labels, write numbers and booleans unchanged and `null` as an empty cell, and quote a cell that holds the delimiter, a quote or a line break. Lines end in CRLF unless `lineEnding: '\n'` is passed; `byteOrderMark: true` adds a UTF-8 BOM. Dates are formatted by the caller.
- `writeXlsx(sheets)` returns the bytes of a workbook (exceljs, loaded on first use). Each sheet has a `name`, `headers`, `rows` of `string | null` cells, an optional `headerBlock` (rows above the headers, for a document number and date) and optional zero-based `textColumns` formatted as text (`@`), so quantities and weights typed into them stay exact strings. Text and headers are neutralized like a CSV export, and no number cells are written. A text column outside the headers is refused. To read such a sheet, pass `createXlsxParser().parse(bytes, { headerRow })` with the 1-based row of the column headers (default 1); the non-empty rows above it come back as `preamble` on the table. A `headerRow` that is not a whole number from 1, is past the last row, or names an empty row is an `ImportParseError`.
- `dryRunReportCsv(report, { labels })` writes the dry-run error report, one line per issue in row order. Pass translated `labels` for the header.

## Ports a host implements

All methods take the tenant id first.

| Port | Purpose |
| --- | --- |
| `ImportJobRepository` | Create, read and update an import job. |
| `ImportRowRepository` | Staged rows with a status, listed in row order. Must persist each `updateRow` before returning. |
| `MappingRepository` | Saved mappings per source system and entity. |
| `CrosswalkRepository` | `(entity, legacy key)` to new id. `put` is idempotent for the same id and throws for a different one. |
| `ReferenceLookup` | Which keys exist for an entity (a module query, the crosswalk, or keys from another file). |
| `CommitRow` | A function that writes one row through the write pipeline (permissions, numbering, audit actor `integration`) and returns the new id. |
| `SheetParser` | Workbook to table. `createXlsxParser()` uses exceljs, loaded on first use. A formula is read as the result saved in the file; one that gives an empty text, or was saved without a result, is blank. |
| `MappingSuggester` | Proposes a mapping for a person to confirm. |

`InMemoryJobRepository`, `InMemoryRowRepository`, `InMemoryMappingRepository` and `InMemoryCrosswalkRepository` implement the repositories for tests.

## Not built yet

- Database-backed repositories (a tenant-scoped staging schema with forced row-level security).
- The upload, mapping and dry-run screens.
- Model-based mapping and translation suggestions (the port exists).
- Dependencies between rows of the same file (parent before child); order is by entity, then row number.
- The durable workflow that calls `commitBatch`, and opening-balance documents (technical plan D33, R2).
