# platform/numbering

Gapless document and master numbering (technical plan D13). One Postgres schema, `numbering`, with `number_series`. The table is company-owned: `tenant_id` and `company_id`, forced row-level security with the `company` ownership kind from `@loomtiq/tenancy`, and the standard columns from `@loomtiq/db`.

A series is keyed by tenant, company, branch (null for a company-wide series), document type and fiscal year label (null for a master-code series). The key treats nulls as equal. `next_value` is the next sequence to hand out. This package does not depend on `@loomtiq/periods`: pass it the label and end year from a resolved period.

## Use

```ts
import { allocate, allocateBlock, saveSeries, seedFromImported } from '@loomtiq/numbering';

const key = {
  companyId,
  branchId,
  documentType: 'sales_order',
  fiscalYear: { label: 'FY27', endYear: 2027 }, // from resolvePeriod / lockPostingPeriod
};

await saveSeries(tx, {
  tenantId,
  actorId,
  ...key,
  prefix: 'SO',
  template: '{prefix}{fy:yy}/{branch}/{seq}',
  maxLength: 16,
});

const { number, sequence } = await allocate(tx, key, { branchCode: '1002' }); // SO27/1002/1
const block = await allocateBlock(tx, key, { branchCode: '1002' }, 20); // 20 consecutive numbers

// Master codes: no branch, no fiscal year.
await allocate(tx, { companyId, documentType: 'item' });

// Imported codes: the counter moves to one past the highest imported sequence.
await seedFromImported(tx, key, 4120);
```

## Gapless allocation

`allocate` and `allocateBlock` run in the caller's transaction as one `UPDATE ... RETURNING` on the series row. Concurrent callers queue on that row lock, so numbers are consecutive and unique, and a rolled-back transaction gives its numbers back. The work also runs in a savepoint: if a number cannot be rendered (too long, missing branch code), the counter is restored even when the caller catches the error and carries on. The row stays locked until the transaction ends, so allocate late in the transaction, after validation, and keep the transaction short. In a posting flow, call `lockPostingPeriod` from `@loomtiq/periods` first so allocation and period close serialise.

The package returns the rendered number only. Document tables keep their own unique index on it.

## Templates

| Token                  | Prints                                                 |
| ---------------------- | ------------------------------------------------------ |
| `{prefix}`             | the series prefix                                      |
| `{fy:yy}`, `{fy:yyyy}` | the year in which the fiscal year ends (`27`, `2027`)  |
| `{branch}`             | `branchCode` passed to `allocate`                      |
| `{company}`            | `companyCode` passed to `allocate`                     |
| `{seq}`, `{seq:6}`     | the sequence, optionally zero-padded to 1 to 18 digits |

Other text is literal: letters, digits, space and `/ - _ . # :`. A template needs exactly one `{seq}`. `saveSeries` validates it when saved (unknown tokens, unmatched braces, `{fy}` on a series with no fiscal year, a fiscal year with no `{fy}`, a fixed part longer than `maxLength`). A branch, company or fiscal year the template needs but the caller did not pass is `missing_context`. Every allocation checks `maxLength` again, because branch codes vary, and refuses with `number_too_long`.

Document numbers are unique per tenant, while a series belongs to one company, branch and fiscal year. So `saveSeries` also refuses a template that can print the numbers of another series of the same document type (`template_clash`). Two series are kept apart by their fixed text, by `{company}` or `{branch}` in both templates, or by `{fy}` within one company. Padding does not keep them apart, and neither do digits next to `{seq}`: `MR{seq}` and `MR1{seq}` both print `MR11`. The check may refuse two series that padding or their years would keep apart in practice; choose another prefix then.

The check does not catch everything:

- It sees only the companies in the caller's scope, and two saves at the same moment do not see each other.
- It does not know branch and company codes, so it misses one typed as text (`MR/KNIT/{seq}` and `MR/{branch}/{seq}`) and one that runs into the sequence (`{branch}{seq}`).
- It misses two templates with the sequence in a different place (`{seq}/{fy:yy}` and `{fy:yy}/{seq}`).

A document module must therefore turn a violation of its unique number index into the refusal `documentNumberErrors.numberTaken` of `@loomtiq/contracts`. Inspection requests and package codes do not yet (#1118).

Saving a series again changes its template, prefix and limit and leaves the counter alone. Failures are `NumberingError` with a stable `code`.

## Limits

`next_value` is a `bigint` read as a JavaScript number, safe to 2^53. Counters are not money.

## Tests

```bash
pnpm exec nx run platform-numbering:test --output-style=static
pnpm exec nx run platform-numbering:integration-test --output-style=static   # needs PostgreSQL
```

The integration tests cover clashing series, 50 concurrent allocations, rollback without a gap, block allocation, series isolation by branch, document type and fiscal year, master codes, imported seeding, the length limit, and tenant and company isolation.
