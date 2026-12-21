# platform/print

Turns a label template in millimetres and field values into one ZPL string for a printer of a given dots per inch (ADR-0033). It has no sockets and no printer driver: sending the string is a later task.

```ts
import { labelTemplateSchema, renderZpl } from '@loomtiq/print';

const template = labelTemplateSchema.parse({
  widthMm: '50.8',
  heightMm: '25.4',
  elements: [{ type: 'text', field: 'name', xMm: '2', yMm: '3', sizeMm: '4' }],
});
renderZpl(template, { name: 'Item A' }, { dpi: 203, copies: 3 });
// '^XA^PW406^LL203^FO16,24^A0N,32^FH^FDItem A^FS^PQ3^XZ'
```

## Glossary

| Term     | Meaning                                                                                                 |
| -------- | ------------------------------------------------------------------------------------------------------- |
| ZPL      | The command language of Zebra label printers. A job runs from `^XA` to `^XZ`.                           |
| Dot      | One printed pixel. Every position in the output is a whole number of dots.                              |
| Template | `labelTemplateSchema`: label width and height in millimetres and a list of elements.                    |
| Element  | One thing on the label: `text`, `code128`, `qr` or `line`. All but `line` read a value by `field` name. |

## Units

Millimetres are decimal strings (`"25.4"`), never numbers. `dots = round_half_up(mm x dpi / 25.4)`, computed with `@loomtiq/decimal`. A size (not a position) is at least 1 dot.

## Element rules

- `text`: `sizeMm` is the character height. `code128`: `widthMm` and `heightMm` are the box; the bars use 2 dots per module. `qr`: `sizeMm` is the side; the modules are as large as the box allows for the value's length, from 2 to 10 dots each. A value that needs smaller modules, or has more than 151 characters, is refused (`symbol_too_wide`). `line`: a filled bar of `widthMm` by `heightMm`.
- Code 128 symbol width is `11 x (characters + 2) + 13` modules. Wider than the box: `symbol_too_wide`, or the element is left out when `onlyIfFits` is true.
- Code 128 and QR values must be printable ASCII (`value_not_encodable`). A Code 128 value may not hold `>`, which the printer reads as a command.

## ZPL rules this package relies on

Written from memory of the Zebra ZPL II manual; none could be checked against a printer or the manual here. Check them on a real printer before the first release.

- `^FH` turns on hex escapes in the next `^FD`; the default escape character is `_`, followed by two hex digits (`^` is `_5E`).
- A field is `^FO` (origin), the element command, `^FD` (data) and `^FS` (end). `^FD` ends at the next `^` or `~`, so those are always escaped.
- `^CI` is not sent, so the default code page applies and non-ASCII shows as `?`.
- `^BY` sets the module width, `^BC` is Code 128, `^BQ` is QR (`^FDQA,` is error correction Q with automatic mode), `^GB` is a box, `^PQ` is the copy count, `^PW`/`^LL` are the label width and length in dots.
- In a Code 128 `^FD`, `>` starts an invocation code.

## Troubleshooting

| Symptom                   | Cause                                             | Fix                                                                 |
| ------------------------- | ------------------------------------------------- | ------------------------------------------------------------------- |
| `value_not_encodable`     | The barcode value has non-ASCII characters or `>` | Fix the data; do not strip it silently                              |
| `symbol_too_wide`         | The symbol does not fit its box                   | Widen the box or shorten the value; a Code 128 may set `onlyIfFits` |
| `value_missing`           | No value was given for an element's `field`       | Pass every field the template names                                 |
| A character prints as `?` | It is outside ASCII                               | Printer fonts for other scripts are out of scope                    |

## Tests

```bash
pnpm exec nx test platform-print
```
