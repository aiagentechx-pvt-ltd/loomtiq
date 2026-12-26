import { eq } from 'drizzle-orm';
import { asUser, countingDatabase, type CountingDatabase } from '@loomtiq/testing';
import { lotResult } from '../../infra/result-schema';
import { inspection } from '../../infra/schema';
import { findEarlierRounds } from '../../infra/round-queries';
import { findStoredUnitScores } from '../../infra/result-repository';
import { askForMore, followUp, followUpBody } from './follow-up-fixtures';
import {
  captureUnit,
  finishInspection,
  finishInspectionBody,
  finishPorts,
  finishUnit,
  finishUnitBody,
} from './finish-fixtures';
import { database } from './request-fixtures';
import {
  clerk,
  createLotsRequest,
  portsWithPlan,
  readRun,
  resetForSampling,
  sampleRowsOf,
  startBody,
  startWith,
  storedInspection,
  tenPercentPlan,
  unitsOf,
} from './start-sample-fixtures';

type Plan = Parameters<typeof portsWithPlan>[0];

/** What a round found: the defects of each unit it judges, and the verdict of the lot. */
interface Round {
  readonly defects: readonly number[];
  readonly lotVerdict?: 'pass' | 'fail';
}

const onePlusThree: Round = { defects: [1, 0, 0, 0], lotVerdict: 'fail' };
const fourGood: Round = { defects: [0, 0, 0, 0] };

describe('the lot result over every round', () => {
  let counting: CountingDatabase;

  beforeAll(() => {
    counting = countingDatabase(database.appUrl, 2);
  });

  afterAll(async () => {
    await counting.end();
  });

  beforeEach(resetForSampling);

  /** Judges the sample, or for a round without one the next units without a result, and finishes the lot. */
  async function judge(requestId: string, { defects, lotVerdict = 'pass' }: Round) {
    const sampled = (await sampleRowsOf(requestId)).map((row) => row.inspectionUnitId);
    const { units } = await readRun(requestId);
    const withoutResult = units
      .filter((unit) => unit.earlierResult === null)
      .map((unit) => unit.inspectionUnitId);
    const unitIds = (sampled.length > 0 ? sampled : withoutResult).slice(0, defects.length);
    for (const [place, unitId] of unitIds.entries()) {
      await captureUnit(unitId, defects[place]);
      await finishUnit(finishUnitBody(unitId));
    }
    await finishInspection(finishInspectionBody(requestId), finishPorts({ lotVerdict }));
  }

  /** Runs these rounds one after the other on one lot; returns the request of each. */
  async function runRounds(rounds: readonly Round[], plan: Plan = tenPercentPlan) {
    const requestIds: string[] = [];
    for (const round of rounds) {
      const previousId = requestIds.at(-1);
      const requestId = previousId
        ? await followUpOf(previousId, round.defects.length)
        : await createLotsRequest([{ lotCode: 'LOT-A', unitCount: 40 }]);
      await startWith(portsWithPlan(plan), startBody(requestId));
      await judge(requestId, round);
      requestIds.push(requestId);
    }
    return requestIds;
  }

  async function followUpOf(requestId: string, furtherUnits: number) {
    await askForMore(requestId, furtherUnits);
    const { data: made } = await followUp(followUpBody(requestId));
    return made.requestId;
  }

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
    const [first = '', second = ''] = await runRounds([onePlusThree, fourGood]);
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
    const [, second = ''] = await runRounds([onePlusThree, { ...fourGood, lotVerdict: 'fail' }]);
    expect(await lotResultOf(second)).toMatchObject({ verdict: 'fail', unitsInspected: 8 });
  });

  it('#2060 TC4 TC8 covers three rounds, each unit once', async () => {
    const [, , third = ''] = await runRounds([onePlusThree, fourGood, fourGood]);
    const result = await lotResultOf(third);
    expect(result?.unitsInspected).toBe(12);
    expect(figuresIn(result?.grade)).toHaveLength(12);
    const { round, units } = await readRun(third);
    expect(round).toBe(3);
    const rounds = units.flatMap((unit) => unit.earlierResult?.round ?? []);
    expect(rounds.sort()).toEqual([1, 1, 1, 1, 2, 2, 2, 2]);
  });

  it('#2060 TC5 TC6 shows the round, and what earlier rounds said of each unit', async () => {
    const [first = '', second = ''] = await runRounds([onePlusThree, fourGood]);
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
    const [, second = '', third = ''] = await runRounds([onePlusThree, fourGood, fourGood]);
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
    const [, second = ''] = await runRounds([onePlusThree, fourGood], null);
    expect(await lotResultOf(second)).toMatchObject({ unitsInspected: 8 });
    expect((await unitsOf(second)).length).toBe(40);
  });
});
