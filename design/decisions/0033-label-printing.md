# ADR-0033: Label printing: the server sends ZPL to registered network printers, through a guarded port

|           |                                                                                                                                                                                                                                                                                                                            |
| --------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Status    | **Accepted by the owner and the CTO office, 21 Dec 2026**: D1 to D9 as written, and the default for every question in "Decisions on open questions"                                                                                                                                                                        |
| Builds on | [ADR-0008](0008-idempotent-commands.md) (idempotent commands), [ADR-0024](0024-pack-format-and-loading.md) (packs), [ADR-0028](0028-inventory-tracking-m2.md) (handling units, one identity, A1 to A5), [ADR-0012](0012-integration-framework.md) (connectors), the [warehouse go-live plan](../warehouse-go-live-plan.md) |
| Changes   | Nothing in an earlier ADR. It is an exception to ADR-0028 A5 until `core/integration` exists (D8)                                                                                                                                                                                                                          |
| Unblocks  | The printing tasks: the contract, `platform/print`, `core/labelling`, the host wiring and the print screens                                                                                                                                                                                                                |

## Context

A warehouse that receives, labels and puts away stock needs a printed label on every handling unit, carton, pallet and bin. What the code does today, checked in the repository:

- Labels come from a browser sheet (`core/purchasing/ui/package-label-sheet.tsx`): one 100 x 150 mm layout for every package, a Code 128 barcode and a QR code of the declared package code, from `readPackageLabels`. It goes through the browser print dialog, so there is no log, no choice of size and no way to tell a first print from a reprint.
- The package code becomes a handling-unit code only when the goods receipt is confirmed. Before that, only purchasing's own package-code match finds it.
- A pallet has no label. Its code is typed or scanned at receiving.
- A bin has no label. The scan resolver finds a place by its **full path**, because a bin code is unique only under its parent. A label with only the bin code fails the scan.
- The scan resolver matches a handling-unit code exactly, ignoring case, and a place by its path (`core/inventory/application/read-scan.ts`).
- The lookup card's "Print label" action is turned off on the handheld.
- The existing guard for tenant-set endpoint URLs refuses 10/8, 172.16/12 and 192.168/16. That is the right rule for a remote service and the wrong one for a desk printer, which sits in exactly those ranges. Its rules cannot be reused.
- No code opens a raw socket to a device. No module owns printers or a print log.

## Decision

### D1. The server sends ZPL to registered printers on TCP port 9100

ZPL is Zebra's label language. The server renders a template to ZPL text and writes it to a registered network printer, behind a `PrinterSender` port. The port is the seam where a device adapter can plug in later (D8).

### D2. Three parts share the work

| Part                               | Holds                                                                                                                                                                                                                                                                       | Why there                                                                                                                                 |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `platform/print` (new, server)     | The label template schema (elements in millimetres), the pure ZPL renderer with escaping, the address guard, the CIDR parser and the network sender                                                                                                                         | Technical, no domain words. Platform never imports core                                                                                   |
| `core/labelling` (new core module) | The printer registry, the print log, the reprint rule, the pallet code issue, the label-kind rules and the schemas of its pack topics. It reads label data through ports (`LabelSubjects`, `AllowedNetworks`, `IssueCodes`), so it imports neither purchasing nor inventory | A print log is not stock. Neither purchasing nor inventory can import the other, and a label before receipt confirm needs purchasing data |
| The API host                       | Wires the subjects (inventory's unit and place reads, purchasing's package labels), the sender, the numbering series and the allow-list                                                                                                                                     | The host is where modules meet                                                                                                            |
| A pack                             | The templates per label kind and handling-unit type, and the reprint reasons, with their words                                                                                                                                                                              | Data only (rule 8)                                                                                                                        |

**Rejected:** `core/labelling` inside `core/inventory`. A label before the receipt is confirmed needs purchasing's data, and inventory would grow a second job (R24).

### D3. The server may reach only the printers a deployment allows

A server that opens sockets is a way to scan a private network. These controls are tested in the platform and module tasks.

1. **Deployment allow-list.** `PRINT_ALLOWED_NETWORKS` is a comma-separated list of IPv4 ranges (CIDR). It is an environment setting, never tenant data, so a tenant administrator cannot aim the server at its own network. Empty means printing is off. An invalid entry stops start-up and names the entry.
2. **IPv4 address only.** No host names, so no DNS rebinding, and no IPv6. Odd spellings (a single decimal number, hexadecimal, fewer than four parts, leading zeros) are refused.
3. **The port is fixed at 9100.** It is not a parameter.
4. **Always refused, even inside the allow-list:** loopback `127/8`, link-local `169.254/16` (it holds the cloud metadata address), `0/8`, multicast and reserved addresses from 224 up.
5. **Registration is permissioned and audited.** The address is checked again on every send, not only at registration.
6. **Write-only.** Bytes a printer sends back are never read, returned or logged.
7. **Limits:** 3 seconds to connect, 10 seconds to write, at most 64 KB per job and at most 50 labels per job.
8. **No injection through data.** Lot codes, item names and supplier labels can come from files a supplier uploads, and `^` or `~` in text is a printer command. Every field value is written with hex escapes. A barcode value that is not printable ASCII is refused, with the value named.

### D4. Every print is logged, and a second print needs a reason

- The log is append-only (rule 7): a job, its labels (subject kind, subject id and the code as printed) and its outcomes.
- An outcome is `sent`, `failed` or `unknown`. `failed` means nothing was written, so the subject still counts as not printed. `unknown` means bytes began and the result is not known, so it counts as printed.
- A second print of the same label for the same kind is a **reprint**. It needs a reason from the pack's list, is linked to the first print and is audited. Printing again without a reason is refused. Reprint has its own permission.
- A print is a command with a `commandId` (ADR-0008). A retry returns the stored result. A job stored with no outcome, because the server stopped between commit and send, is sent once and recorded. A resend can print a duplicate label, which costs paper only.

### D5. Templates are pack data; the printer record holds size and resolution

- A template is in millimetres, with elements for text, Code 128, QR and lines. A pack holds one per label kind and handling-unit type (ADR-0024). A change is a release. A tenant override is a later decision.
- A printer record holds its resolution (203, 300 or 600 dpi) and its label size. A template whose size differs from the printer's by more than 1 mm is refused. Changing the printer model is data, not code.
- Phase 1 labels carry codes, numbers and Latin text only. Other scripts need printer fonts, and the models are not known.

### D6. A label holds the code the scan resolver understands

- A handling-unit, carton or pallet label holds the unit's code.
- A bin label holds the place's full path, as a barcode only when it fits, as a QR code, and as text.
- A lot code is not printed as a carrier. No GS1 SSCC is printed, because the aliases of ADR-0028 A3 are not built.
- The scanners must have Code 128 and QR switched on. That is a set-up note for the floor.

### D7. New pallet codes come from a numbering series

A command issues a number of new codes from the company's numbering series for pallets and prints them. A code becomes a handling unit when a receipt first uses it, so a scan finds nothing until then, which is expected. Codes are recorded as issued, so they can be reprinted. A failed send leaves the codes issued: the series is not gapless for printed labels.

### D8. Printers are an exception to ADR-0028 A5 until `core/integration` exists

A5 says devices connect through the connector layer. That layer is not built. Printing goes through `PrinterSender` meanwhile, and an adapter replaces the sender when the layer exists. Nothing else in A5 changes.

### D9. A site must have a network route to its printers

The API needs a route to the printers, on the premises or by a site VPN. If it has none, a relay at the site that polls outbound is the fallback. **The relay is not built here and needs a separate decision.**

## Decisions on open questions

The owner and the CTO office accepted every default below on 21 Dec 2026.

| #   | Question                                                      | Default                                                                                                                                                                                      |
| --- | ------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Q1  | Can the API reach the printers on port 9100?                  | Yes, as a stated precondition for a site (D9). If not, the relay above, in its own plan                                                                                                      |
| Q2  | Printer model, resolution and label sizes                     | 203 dpi. 100 x 150 mm for unit, carton and pallet labels, and 100 x 50 mm for a unit end and a bin. Latin text only. The sizes are assumptions until the model and the label stock are known |
| Q3  | A new core module, or inside inventory                        | A new module, `core/labelling` (D2)                                                                                                                                                          |
| Q4  | Templates as pack data or tenant data                         | Pack data. A tenant override later                                                                                                                                                           |
| Q5  | What a pallet label shows                                     | The code and the branch, as a barcode, a QR code and text. The contents come from a scan                                                                                                     |
| Q6  | Who issues pallet codes                                       | The labelling module, from a numbering series, not gapless (D7). Numbering of other handling-unit codes by the server stays out of this ADR                                                  |
| Q7  | Refuse receiving a package that was never printed             | Not in the first set of tasks. The print log comes first, and the exact rule text is confirmed by the owner before it is built                                                               |
| Q8  | Designs for the printer setup, reprint dialog and job history | The base admin pattern, with the tech lead's explicit yes. No mockup is invented                                                                                                             |

The browser label sheet stays as a fallback. Printing from the handheld is a later task and is online only.

## Consequences

- **New code:** `platform/print`, the module `core/labelling`, a `labelling` contract, two pack topics (`label-templates` and `label-reprint-reasons`) and the host wiring. The generators make the projects.
- **Schema:** four tables in `core/labelling` (`printer`, `print_job`, `print_job_label`, `print_job_outcome`), each with `tenant_id` and forced row-level security. The last three are append-only. No raw SQL file is needed. The new migration goes through the usual review.
- **Permissions:** `labelling.printer.view`, `labelling.printer.save`, `labelling.print.save` and `labelling.reprint.save`. A storekeeper prints and a supervisor reprints.
- **Deployment:** the new environment setting `PRINT_ALLOWED_NETWORKS`, and the network route of D9. The deploy runbook gets both.
- **No new dependency.** ZPL is built as text, and sockets are Node's own.
- **Risks:** a server that opens sockets is guarded only by D3, so each control has a test. A printer that stalls after bytes began leaves an `unknown` outcome, and a person decides whether to print again.
- **Not in this change:** printing from the handheld, the block on receiving an unprinted package (Q7), non-Latin fonts, RFID encoding, the relay, and the offline work, which needs its own approval.

## Alternatives considered

| Option                                                    | Why not                                                                            |
| --------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Keep the browser sheet only                               | No log, one size, no audited reprint, and a person must be at a desk with a driver |
| A print helper installed on each desk computer            | A program to install and update on every computer, and no log on the server        |
| Reuse the guard for tenant-set endpoint URLs              | It refuses private ranges, which is where printers sit                             |
| A tenant-editable printer address with no deployment list | A tenant administrator could aim the server at any host on its network             |
| Host names for printers                                   | DNS rebinding. An address is checked as written                                    |
| Labelling inside `core/inventory`                         | A label before the receipt is confirmed needs purchasing's data                    |
