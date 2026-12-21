# platform/print

Turns a label template in millimetres and field values into one ZPL string for a printer of a given dots per inch (ADR-0033), and sends that string to a network printer the deployment allows.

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

Sending goes through the guarded sender:

```ts
import { createGuardedSender, parseNetworks } from '@loomtiq/print';

const sender = createGuardedSender({ allowedNetworks: parseNetworks('192.168.10.0/24') });
await sender.send({ host: '192.168.10.5', zpl }); // 'sent', 'failed' or 'unknown'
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

## Security

A server that opens sockets can be used to scan the network it sits in. These rules stop that (ADR-0033 D3), and each has a test.

- **Allow-list.** `parseNetworks` reads the deployment's setting: IPv4 ranges separated by commas, each starting at its first address (`192.168.10.0/24`; one printer is `/32`). A bad entry throws and is named. A blank setting is an empty list, and then every send is refused. The setting comes from the environment, never from a tenant.
- **Always refused, whatever the list says:** `0/8`, loopback `127/8`, link-local `169.254/16` (it holds the cloud metadata address), and everything from `224.0.0.0` up. Private ranges are allowed when listed, because that is where printers are.
- **IPv4 as four plain decimal numbers only.** No names, so no DNS lookup, no IPv6 and no other spelling of an address.
- **Port 9100 only.** An address that comes with another port is refused, and the connection always uses the constant.
- **Checked on every send**, not only when a printer is registered.
- **At most 64 KB a job**, counted in bytes and refused before connecting.
- **Write-only.** What a printer sends back is thrown away unread. Nothing here logs, and no error holds the job.
- **`writeBytes` has no guard**, so it is not exported from `index.ts`. Do not export it.

### What an outcome means

| Outcome   | Meaning                                                                                                                                                                    |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `failed`  | No connection within 3 seconds, or it was refused. Nothing was written, so a resend is safe                                                                                |
| `unknown` | The connection was made, and then came an error, a close before every byte was handed over, or 10 seconds without a finished close. A label may have come out              |
| `sent`    | This machine handed over every byte and the connection closed without an error. It does not prove that the printer read them: one that closes at once can also give `sent` |

The line between `failed` and `unknown` is the moment the connection opens: writing starts there, and nothing is queued before it. A printer that never closes its side gives `unknown`. Check this on a real printer before the first release.

## Troubleshooting

| Symptom                                   | Cause                                                                                | Fix                                                                          |
| ----------------------------------------- | ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| `value_not_encodable`                     | The barcode value has non-ASCII characters or `>`                                    | Fix the data; do not strip it silently                                       |
| `symbol_too_wide`                         | The symbol does not fit its box                                                      | Widen the box or shorten the value; a Code 128 may set `onlyIfFits`          |
| `value_missing`                           | No value was given for an element's `field`                                          | Pass every field the template names                                          |
| A character prints as `?`                 | It is outside ASCII                                                                  | Printer fonts for other scripts are out of scope                             |
| `printing_not_configured`                 | The list of allowed networks is empty                                                | Set the deployment's printer networks                                        |
| `printer_address_not_allowed`             | The address is outside the list, always refused, not plain IPv4, or has another port | The message says which; fix the printer record or the deployment's list      |
| `print_job_too_large`                     | The job is over 64 KB                                                                | Print fewer labels in one job                                                |
| Labels print but the outcome is `unknown` | The printer did not close the connection within 10 seconds                           | Check for paper out or a pause, and the printer's connection timeout setting |

## Tests

```bash
pnpm exec nx test platform-print
pnpm exec nx run platform-print:integration-test --skip-nx-cache # a local socket server, no database
```
