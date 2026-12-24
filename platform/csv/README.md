# platform/csv

Platform library `@loomtiq/csv` (`runtime:universal`): writes CSV that is safe to open in a spreadsheet. Every CSV or spreadsheet export, on the server and in the browser, uses these functions, so the rule has one definition (technical plan D40). Reading files is the job of `@loomtiq/migration`.

```ts
import { neutralizeFormula, toCsv } from '@loomtiq/csv';

const csv = toCsv(['Code', 'Name'], [['G-01', '=1+1']], { delimiter: ';' }); // G-01;'=1+1
sheet.getCell('A1').value = neutralizeFormula(text); // spreadsheet writers
```

- `isFormulaLike(text)` is true when the text starts with `=` or `@`, a tab or a carriage return, or with `+` or `-` followed by formula syntax (a call, a range, a pipe, a cell reference). Leading whitespace, zero-width characters and a BOM are skipped first, and full-width `＝ ＋ － ＠` count as their ASCII forms. Plain signed numbers (`-12.50`, `+3%`) and bullet text (`- Large boxes`) are not formulas.
- `neutralizeFormula(text)` prefixes `'` to formula-like text. Applying it again changes nothing.
- `csvCell` and `toCsv` neutralize text cells and header labels, write numbers and booleans unchanged and `null` as an empty cell, and quote a cell that holds the delimiter, a quote or a line break. Lines end in CRLF unless `lineEnding: '\n'` is passed; `byteOrderMark: true` adds a UTF-8 BOM. Dates are formatted by the caller.

```bash
pnpm exec nx test platform-csv
```
