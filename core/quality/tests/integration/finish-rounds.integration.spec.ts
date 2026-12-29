import { eq } from 'drizzle-orm';
import { asUser, countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import { lotResult } from '../../infra/result-schema';
import { inspection } from '../../infra/schema';
import { findEarlierRounds } from '../../infra/round-queries';
import { findStoredUnitScores } from '../../infra/result-repository';
import { database } from './request-fixtures';
import { fourPass, oneOfFourFails, runRounds } from './round-fixtures';
import {
  clerk,
  readRun,
  resetForSampling,
  sampleRowsOf,
  storedInspection,
  unitsOf,
} from './start-sample-fixtures';

describe('the lot result over every round', () => {
  let counting: CountingDatabase;

  beforeAll(() => {
    counting = countingDatabase(database.appUrl, 2);
  });

  afterAll(async () => {
    await counting.end();
  });

  beforeEach(resetForSampling);

  async function lotResultOf(requestId: string) {
    const [found] = await asUser(database, clerk(), (tx) =>
      tx
        .select({
          verdict: lotResult.verdict,
          grade: lotResult.grade,
          unitsInspected: lotResult.unitsInspected,
          version: lotResult.version,
        })
        .from(lotResult)
        .innerJoin(inspection, eq(inspection.id, lotResult.inspectionId))
        .where(eq(inspection.requestId, requestId)),
    );
    return found;
  }

  /** The figures of the units a lot result was scored from, which the fake method keeps in its grade. */
  const figuresIn = (grade: string | null | undefined) => (grade ?? '').split('|').sort();

  it('#2060 TC1 TC2 TC3 scores the units of both rounds, the failed one included', async () => {
    const [first = '', second = ''] = await runRounds([oneOfFourFails, fourPass]);
    const ofSecond = await lotResultOf(second);
    expect(ofSecond).toMatchObject({ verdict: 'pass', unitsInspected: 8 });
    const good = Array.from({ length: 7 }, () => '0.500000');
    expect(figuresIn(ofSecond?.grade)).toEqual([...good, '1.500000']);
    expect(await lotResultOf(first)).toMatchObject({
      verdict: 'fail',
      unitsInspected: 4,
      version: 1,
    });
  });

  it('#2060 TC3 stores the verdict of the method over all rounds when it fails the lot', async () => {
    const [, second = ''] = await runRounds([oneOfFourFails, { ...fourPass, lotVerdict: 'fail' }]);
    expect(await lotResultOf(second)).toMatchObject({ verdict: 'fail', unitsInspected: 8 });
  });

  it('#2060 TC4 TC8 covers three rounds, each unit once', async () => {
    const [, , third = ''] = await runRounds([oneOfFourFails, fourPass, fourPass]);
    const result = await lotResultOf(third);
    expect(result?.unitsInspected).toBe(12);
    expect(figuresIn(result?.grade)).toHaveLength(12);
    const { round, units } = await readRun(third);
    expect(round).toBe(3);
    const rounds = units.flatMap((unit) => unit.earlierResult?.round ?? []);
    expect(rounds.sort()).toEqual([1, 1, 1, 1, 2, 2, 2, 2]);
  });

  it('#2060 TC5 TC6 shows the round, and what earlier rounds said of each unit', async () => {
    const [first = '', second = ''] = await runRounds([oneOfFourFails, fourPass]);
    const run = await readRun(second);
    expect(run).toMatchObject({ round: 2, furtherUnits: 4, lotResult: { rounds: 2 } });
    const judgedLabels = (await sampleRowsOf(first)).map((row) => row.label);
    const earlier = run.units.filter((unit) => unit.earlierResult !== null);
    expect(earlier.map((unit) => unit.label)).toEqual(judgedLabels);
    expect(earlier.map((unit) => unit.earlierResult)).toEqual([
      { round: 1, verdict: 'fail' },
      { round: 1, verdict: 'pass' },
      { round: 1, verdict: 'pass' },
      { round: 1, verdict: 'pass' },
    ]);
    const firstRun = await readRun(first);
    expect(firstRun).toMatchObject({
      round: 1,
      furtherUnits: null,
      lotResult: { rounds: 1, unitsInspected: 4, verdict: 'fail' },
    });
    expect(firstRun.units.every((unit) => unit.earlierResult === null)).toBe(true);
  });

  it('#2060 TC7 finds the scores of one more round with one more statement', async () => {
    const [, second = '', third = ''] = await runRounds([oneOfFourFails, fourPass, fourPass]);
    async function statementsFor(requestId: string, unitCount: number) {
      const run = await storedInspection(requestId);
      counting.reset();
      const scores = await asUser({ ...database, app: counting.db }, clerk(), async (tx) => {
        const rounds = await findEarlierRounds(tx, requestId);
        const inspectionIds = rounds.map((round) => round.inspectionId);
        return findStoredUnitScores(tx, [run?.id ?? '', ...inspectionIds]);
      });
      expect(scores).toHaveLength(unitCount);
      return counting.statements();
    }
    const forSecond = await statementsFor(second, 8);
    expect(await statementsFor(third, 12)).toBe(forSecond + 1);
  });

  it('#2060 TC9 finishes a further round of an inspection that had no plan', async () => {
    const [, second = ''] = await runRounds([oneOfFourFails, fourPass], { plan: null });
    expect(await lotResultOf(second)).toMatchObject({ unitsInspected: 8 });
    expect((await unitsOf(second)).length).toBe(40);
  });
});
