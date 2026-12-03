import { uuidv7 } from '@loomtiq/db';
import { postgresCode, useTestDatabase } from '@loomtiq/testing';
import {
  withScopedTransaction,
  type ScopeResolver,
  type VerifiedAuthContext,
} from '@loomtiq/tenancy';
import { fiscalPeriod } from '../../infra/schema';
import {
  createFiscalYear,
  listPeriods,
  lockPostingPeriod,
  resolvePeriod,
  transitionPeriod,
  type PeriodRights,
} from '../../src';

const database = useTestDatabase();

const tenantA = uuidv7();
const tenantB = uuidv7();
const companyA = uuidv7();
const companyA2 = uuidv7();
const companyB = uuidv7();
const actor = uuidv7();
const everything: PeriodRights = { can: () => true };

function auth(tenantId: string): VerifiedAuthContext {
  return { tenantId, userId: actor, assignment: { level: 'corporate' } };
}

function scope(...companyIds: string[]): ScopeResolver {
  return { resolve: () => Promise.resolve({ branchIds: [], companyIds }) };
}

function inTenant<T>(
  tenantId: string,
  companyIds: string[],
  run: Parameters<typeof withScopedTransaction<T>>[3],
): Promise<T> {
  return withScopedTransaction(database.app, auth(tenantId), scope(...companyIds), run);
}

async function failure(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('Expected the call to fail.');
}

/** April start: FY27 runs 2026-04-01 to 2027-03-31. Period 8 is November 2026. */
function seedYear(tenantId = tenantA, companyId = companyA, startMonth = 4, startYear = 2026) {
  return inTenant(tenantId, [companyId], (tx) =>
    createFiscalYear(tx, { tenantId, companyId, actorId: actor, startMonth, startYear }),
  );
}

describe('fiscal periods', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('creates a year with twelve open periods and resolves a business date', async () => {
    const year = await seedYear();
    expect(year).toMatchObject({ label: 'FY27', startsOn: '2026-04-01', endsOn: '2027-03-31' });
    expect(year.periodIds).toHaveLength(12);

    const periods = await inTenant(tenantA, [companyA], (tx) => listPeriods(tx, year.id));
    expect(periods.map((period) => period.status)).toEqual(Array(12).fill('open'));

    const period = await inTenant(tenantA, [companyA], (tx) =>
      resolvePeriod(tx, companyA, '2026-11-16'),
    );
    expect(period).toMatchObject({
      id: year.periodIds[7],
      fiscalYearLabel: 'FY27',
      fiscalYearEndYear: 2027,
      periodNo: 8,
      startsOn: '2026-11-01',
      endsOn: '2026-11-30',
      status: 'open',
    });
    const edge = await inTenant(tenantA, [companyA], (tx) =>
      resolvePeriod(tx, companyA, '2027-03-31'),
    );
    expect(edge.periodNo).toBe(12);

    const missing = await failure(
      inTenant(tenantA, [companyA], (tx) => resolvePeriod(tx, companyA, '2027-04-01')),
    );
    expect(missing).toMatchObject({ code: 'no_period' });
    const timestamp = await failure(
      inTenant(tenantA, [companyA], (tx) => resolvePeriod(tx, companyA, '2026-11-16T09:00:00Z')),
    );
    expect(timestamp).toMatchObject({ code: 'invalid_date' });
  });

  it('refuses overlapping years and periods in the database', async () => {
    await seedYear();
    // Same company, a February year (FY28) that overlaps February and March 2027.
    const overlap = await failure(seedYear(tenantA, companyA, 2, 2027));
    expect(overlap).toMatchObject({ code: 'period_overlap' });
    const same = await failure(seedYear());
    expect(same).toMatchObject({ code: 'fiscal_year_exists' });

    // Another company may use the same dates.
    await expect(seedYear(tenantA, companyA2, 4, 2026)).resolves.toMatchObject({ label: 'FY27' });

    // A regular period that overlaps another is refused by the exclusion constraint itself.
    const [existing] = await inTenant(tenantA, [companyA], (tx) => tx.select().from(fiscalPeriod));
    if (!existing) {
      throw new Error('Expected a period.');
    }
    const row = (periodKind: string, periodNo: number) => ({
      tenantId: tenantA,
      companyId: companyA,
      createdBy: actor,
      updatedBy: actor,
      fiscalYearId: existing.fiscalYearId,
      periodKind,
      periodNo,
      startsOn: existing.startsOn,
      endsOn: existing.endsOn,
    });
    const raw = await failure(
      inTenant(tenantA, [companyA], (tx) => tx.insert(fiscalPeriod).values(row('regular', 99))),
    );
    expect(postgresCode(raw)).toBe('23P01');

    // An adjustment period is outside the constraint, so it may overlap the last regular period.
    await inTenant(tenantA, [companyA], (tx) =>
      tx.insert(fiscalPeriod).values(row('adjustment', 1)),
    );
  });

  it('moves a period through its states', async () => {
    const year = await seedYear();
    const periodId = year.periodIds[7] ?? '';
    const move = (to: 'open' | 'soft_closed' | 'closed', rights = everything, reason?: string) =>
      inTenant(tenantA, [companyA], (tx) =>
        transitionPeriod(tx, { periodId, to, actorId: actor, rights, reason }),
      );
    const status = async () =>
      (await inTenant(tenantA, [companyA], (tx) => resolvePeriod(tx, companyA, '2026-11-16')))
        .status;

    await move('soft_closed');
    expect(await status()).toBe('soft_closed');
    await move('open');
    await move('soft_closed');
    await expect(move('closed', { can: (right) => right === 'soft_close' })).rejects.toMatchObject({
      code: 'transition_forbidden',
    });
    await move('closed');
    expect(await status()).toBe('closed');
    await expect(move('open')).rejects.toMatchObject({ code: 'transition_not_allowed' });
    await expect(move('soft_closed')).rejects.toMatchObject({ code: 'reason_required' });
    await move('soft_closed', everything, 'Late supplier invoice');
    expect(await status()).toBe('soft_closed');
    await expect(
      inTenant(tenantA, [companyA], (tx) =>
        transitionPeriod(tx, {
          periodId: uuidv7(),
          to: 'soft_closed',
          actorId: actor,
          rights: everything,
        }),
      ),
    ).rejects.toMatchObject({ code: 'not_found' });
  });

  it('refuses posting to a closed period and to a soft-closed one without permission', async () => {
    const year = await seedYear();
    const periodId = year.periodIds[7] ?? '';
    const post = (allowSoftClosed: boolean) =>
      inTenant(tenantA, [companyA], (tx) =>
        lockPostingPeriod(tx, { companyId: companyA, documentDate: '2026-11-16', allowSoftClosed }),
      );
    const move = (to: 'soft_closed' | 'closed') =>
      inTenant(tenantA, [companyA], (tx) =>
        transitionPeriod(tx, { periodId, to, actorId: actor, rights: everything }),
      );

    await expect(post(false)).resolves.toMatchObject({ id: periodId, status: 'open' });
    await move('soft_closed');
    await expect(post(false)).rejects.toMatchObject({ code: 'period_soft_closed' });
    await expect(post(true)).resolves.toMatchObject({ id: periodId, status: 'soft_closed' });
    await move('closed');
    await expect(post(true)).rejects.toMatchObject({ code: 'period_closed' });
    await expect(post(false)).rejects.toMatchObject({ code: 'period_closed' });
  });

  it('makes a close wait for a posting that holds the share lock', async () => {
    const year = await seedYear();
    const periodId = year.periodIds[7] ?? '';
    let locked: () => void = () => undefined;
    const holding = new Promise<void>((resolve) => {
      locked = resolve;
    });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const posting = inTenant(tenantA, [companyA], async (tx) => {
      await lockPostingPeriod(tx, {
        companyId: companyA,
        documentDate: '2026-11-16',
        allowSoftClosed: false,
      });
      locked();
      await gate;
    });
    await holding;

    let closed = false;
    const closing = inTenant(tenantA, [companyA], (tx) =>
      transitionPeriod(tx, { periodId, to: 'soft_closed', actorId: actor, rights: everything }),
    ).then(() => {
      closed = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    expect(closed).toBe(false);
    release();
    await posting;
    await closing;
    expect(closed).toBe(true);
  });

  it('keeps one tenant and one company out of another', async () => {
    const year = await seedYear();
    await seedYear(tenantB, companyB);

    const otherTenant = await inTenant(tenantB, [companyA], (tx) => tx.select().from(fiscalPeriod));
    expect(otherTenant.every((row) => row.tenantId === tenantB)).toBe(true);
    await expect(
      inTenant(tenantB, [companyA], (tx) => resolvePeriod(tx, companyA, '2026-11-16')),
    ).rejects.toMatchObject({ code: 'no_period' });

    await expect(
      inTenant(tenantA, [companyA2], (tx) => resolvePeriod(tx, companyA, '2026-11-16')),
    ).rejects.toMatchObject({ code: 'no_period' });
    const hidden = await inTenant(tenantA, [companyA2], (tx) => listPeriods(tx, year.id));
    expect(hidden).toEqual([]);
    await expect(
      inTenant(tenantA, [companyA2], (tx) =>
        transitionPeriod(tx, {
          periodId: year.periodIds[0] ?? '',
          to: 'soft_closed',
          actorId: actor,
          rights: everything,
        }),
      ),
    ).rejects.toMatchObject({ code: 'not_found' });

    // A write for a company outside the session is rejected by the policy.
    const forged = await failure(
      inTenant(tenantA, [companyA2], (tx) =>
        createFiscalYear(tx, {
          tenantId: tenantA,
          companyId: companyA,
          actorId: actor,
          startMonth: 4,
          startYear: 2030,
        }),
      ),
    );
    expect(postgresCode(forged)).toBe('42501');

    expect(await database.app.select().from(fiscalPeriod)).toEqual([]);
  });
});
