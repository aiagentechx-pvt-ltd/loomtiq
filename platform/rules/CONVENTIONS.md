# Decision table conventions

Decision tables on the ZEN engine (technical plan D18) let a tenant change a policy without a code change. They are not a place to hide business logic.

## What belongs in a table

- **Routes**: which approver role and how many levels a document needs, by document type, branch and amount band.
- **Codes**: which code, category or account a case maps to.
- **Thresholds**: the limits a policy compares against.
- **Switches**: per transaction type, what the date policy allows (future dates, backdating, approval for backdating; technical plan D12).

A table says what the policy is. The code that calls it enforces it.

## What stays in tested domain code

- Any calculation: rebate slabs, valuation, settlement, tax amounts, rounding. These are domain code with fixture tests (technical plan D17).
- Anything that writes, posts or changes state.
- Any rule whose wrong answer loses or misstates money without a reviewer seeing it.

If a table would need a formula in a cell, move the logic to code and let the table choose a route or code.

## Rules for every table

1. Amounts and quantities are decimal strings. The service rejects JavaScript numbers and any `amount`, `quantity`, `qty` field (or name ending in one) that is not a decimal string.
2. `number($)` in a cell only picks a row. It is an IEEE float and is not exact. The output copies the input string through unchanged (`"amountOut": "amount"`). The service fails the call if a result rewrites a guarded string.
3. Only input, output, decision table and expression nodes are allowed. No function node (runs JavaScript) and no decision node (loads another graph by key).
4. Use hit policy `first` and end with a fallback row, so every input has an answer. Put the cautious answer in the fallback (for example "route to review").
5. Rows are never edited. A change is a new version: an insert with a higher version and a later `effective_from`. `evaluate(key, input, asOf)` picks the newest version with `effective_from <= asOf`, so past documents keep their past answer.
6. Mark every placeholder number as a sample (`x-meta.sample` and the `note`). Do not ship sample thresholds as policy.

## Adding a template

1. Add `<key>.json` (a ZEN document) and `<key>.cases.json` to `src/templates/`, and list the key in `src/templates/index.ts`.
2. Write cases for every row and for both sides of every threshold, including the fallback.
3. `pnpm exec nx run platform-rules:test` evaluates every case against its table.
