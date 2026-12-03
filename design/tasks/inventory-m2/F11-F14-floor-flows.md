# F11–F14: Floor app flows: receive, put-away, transfer, move a handling unit

**Not ready.** `products/loomtiq/apps/mobile` does not exist; there is no `platform/mobile-kit`, `platform/mobile-ui` or `runtime:mobile` tag. The fields below that need those are left open on purpose. Planned with the floor lane after M2-Q4.

| Task | Goal | Module | Depends on |
| --- | --- | --- | --- |
| F11 | Receive: scan the item (GS1 or GTIN), enter the lot and its values, scan or enter the handling-unit code, choose a receiving place, post a receipt | `products/loomtiq/apps/mobile` | Floor F03, F03b, F05, F10 (offline queue); INV-M2-T21 |
| F12 | Put-away: scan a handling unit (or a loose stock line), scan the storage place, post a handling-unit put-away or a put-away line | `products/loomtiq/apps/mobile` | F11 |
| F13 | Transfer: as F12, with the transfer types | `products/loomtiq/apps/mobile` | F12 |
| F14 | Move a handling unit (including a pallet), and put a unit on or off a pallet | `products/loomtiq/apps/mobile` | F13 |

Open fields, to fill when F03 is merged:
- **Files:** the screen folder layout F03 sets.
- **Copy this:** the first F09 screen.
- **Contract:** INV-M2-T02 to INV-M2-T04 paths are already fixed.
- **Acceptance:**
  - a scan resolves through `/v1/inventory/scan`;
  - each post carries a `commandId` made once per intent and a device sequence (ADR-0008);
  - an offline post is queued and replayed once;
  - a refusal is kept on the device with its field.
- **Out of scope:** label printing; leased ranges (M2-Q7).
