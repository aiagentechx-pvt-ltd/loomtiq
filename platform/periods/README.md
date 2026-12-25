# platform/periods

Fiscal calendars and period control (technical plan D12, D37). One Postgres schema, `periods`, with `fiscal_year` and `fiscal_period`. Both tables are company-owned: `tenant_id` and `company_id`, forced row-level security with the `company` ownership kind from `@loomtiq/tenancy`, and the standard columns from `@loomtiq/db`.

Every function takes the caller's transaction (`tx`), usually from `withScopedTransaction`. Dates are plain `YYYY-MM-DD` business dates. A timestamp or an impossible date is refused with `invalid_date`. Failures are `PeriodError` with a stable `code`.

## Use

```ts
import {
  createFiscalYear,
  lockPostingPeriod,
  resolvePeriod,
  transitionPeriod,
} from '@loomtiq/periods';

// April start: FY27 is 2026-04-01 to 2027-03-31, twelve open monthly periods.
await createFiscalYear(tx, { tenantId, companyId, actorId, startMonth: 4, startYear: 2026 });

// The period for a business date. The user never picks a year first.
const period = await resolvePeriod(tx, companyId, '2026-11-16');

// Inside a posting transaction: resolve, share-lock the row, refuse closed periods.
const locked = await lockPostingPeriod(tx, {
  companyId,
  documentDate: '2026-11-16',
  allowSoftClosed: userMayPostToSoftClosed,
});
// locked.fiscalYearLabel and locked.fiscalYearEndYear feed @loomtiq/numbering.

await transitionPeriod(tx, {
  periodId,
  to: 'closed',
  actorId,
  rights: { can: (right) => granted.has(map[right]) },
});
```

## Calendar steps

`addDaysToBusinessDate(date, days)` and `addMonthsToBusinessDate(date, months)` step a business date by the calendar, with no clock and no time zone. A month step ends on the month's last day when the day does not exist there: 31 August plus six months is 28 February, or 29 in a leap year. It takes zero or more whole months and refuses anything else with `invalid_months`. `daysBetween(from, to)` is how many days `to` is after `from`, below zero when it is before.

## Report windows

`reportWindowsOf(period, businessDate)` gives the dates a report covers and the ones to compare them with, so that "last 30 days" means the same in every module. Both ends are included. `weekStartOf` and `weekStartsOf` give the Mondays for a chart by week. They need no transaction. Quarters are calendar quarters, not those of the company's fiscal year.

| Period            | Current                                  | Previous                                                                                 |
| ----------------- | ---------------------------------------- | ---------------------------------------------------------------------------------------- |
| `last_30_days`    | The date and the 29 days before it       | The 30 days before that                                                                  |
| `this_week`       | Monday to the date                       | The same weekdays one week earlier                                                       |
| `quarter_to_date` | The first day of the quarter to the date | As many days from the start of the quarter before, up to that quarter's last day at most |

## States

`open`, `soft_closed`, `closed`.

| From          | To            | Right needed | Notes                |
| ------------- | ------------- | ------------ | -------------------- |
| `open`        | `soft_closed` | `soft_close` |                      |
| `soft_closed` | `open`        | `soft_close` |                      |
| `soft_closed` | `closed`      | `close`      |                      |
| `closed`      | `soft_closed` | `reopen`     | a reason is required |

Anything else is `transition_not_allowed`. The package does not know permission keys: the caller passes `rights.can(right)` and maps the three rights to its own permissions. `assertPostable(period, { allowSoftClosed })` refuses a closed period always and a soft-closed period unless the caller says the user may post to it.

## Locking

`resolvePeriod(..., { lock: 'share' })` and `lockPostingPeriod` take `FOR SHARE` on the period row and read the status under that lock. `transitionPeriod` takes `FOR UPDATE`. A close therefore waits for postings in flight, and a posting that starts after the close sees the new status. Number allocation in the same transaction (`@loomtiq/numbering`) then serialises with the close too.

## Data model

- `fiscal_year(label, starts_on, ends_on, calendar_type)`. The label is `FY` plus the two-digit year in which the year ends, so April 2026 to March 2027 is `FY27` and a January start ends in its own year. A company that changes its start month must give the new years a label not already used.
- `fiscal_period(fiscal_year_id, period_kind, period_no, starts_on, ends_on, status)`.
- Exclusion constraints `fiscal_period_no_overlap` and `fiscal_year_no_overlap` stop one company from having overlapping ranges. The period constraint applies to `period_kind = 'regular'` only.
- Room for later work, not implemented: `calendar_type` other than `monthly` (4-4-5, 52/53-week) and `period_kind = 'adjustment'`, which may overlap the last regular period. `resolvePeriod` only ever returns regular periods.
- The exclusion constraints need the `btree_gist` extension. Migration `0002_no_overlap.sql` creates it as the migration user, so that user needs the right to create extensions (a superuser, or `CREATE` on the database).

Migration `0003_drop_finance_core.sql` drops the schema of a module that was removed ([ADR-0002](../../design/decisions/0002-tiers-platform-core-editions.md)). It is here because the runner reads migrations only from modules that exist. It touches nothing in this schema.

Not built here: the date-control stage of the write pipeline, backdate relaxation, and future-date policy. Audit rows for period changes come from the write path.

## Tests

```bash
pnpm exec nx run platform-periods:test --output-style=static
pnpm exec nx run platform-periods:integration-test --output-style=static   # needs PostgreSQL
```

The integration tests cover overlap refusal in the database, state transitions, posting into closed and soft-closed periods, a close waiting on a posting's share lock, and tenant and company isolation.
