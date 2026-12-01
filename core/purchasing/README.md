# purchasing

Tier `core`. Postgres schema `purchasing.*`. Nx tags: `tier:core`, `module:purchasing`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/purchasing`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

## Glossary

- **Purchase order (PO):** what we ordered from one supplier, with lines.
- **Expected receipt** (also a packing list or advance shipping notice, ASN): what the supplier says it is sending against PO lines. It may list declared handling units. It is optional.
- **Goods receipt note (GRN):** the record of what was counted at the dock.
- **Handling unit:** one physical pack that moves as a whole, such as a pallet, a box or a drum.
- **Tolerance:** the percent a counted quantity may differ from the open quantity before approval is needed (`domain/receipt-tolerance.ts`).
- **Accepted quantity:** the counted quantity less goods that are damaged, wrong, returned or claimed. It is what gets posted.
- **Stage:** where an inbound document is: expected, unloading, in review or confirmed. The inbound board shows one row per expected receipt, or per goods receipt made without one.
- **Receiving:** counting what arrived against a purchase-order line, often seeded by an expected receipt.
- **Discrepancy:** a counted difference with a reason and a disposition (accept, return, claim, inspect). Damaged and wrong-item lines cannot be accepted.
- **Tolerance / needs approval:** a count beyond the over or under percent needs a second person with the approve permission (D31).

## Commands

A purchase order is saved (draft, no number), then confirmed (number, version 2). An expected receipt is saved against lines of a confirmed order of the same supplier, then submitted (number). The number series (`purchase_order`, `expected_receipt`) must exist; a missing one shows as `series_not_found`.

## Troubleshooting

