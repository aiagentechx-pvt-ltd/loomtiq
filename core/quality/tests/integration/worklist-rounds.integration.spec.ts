import { countingDatabase } from '@loomtiq/testing';
import { readWorklist, type QualityReader } from '../../application/read-worklist';
import { clerk } from './capture-fixtures';
import { decideWith, decisionBodyAt } from './decide-fixtures';
import {
  branchOf,
  create,
  database,
  fakeStatusPort,
  home,
  ports,
  outputBody,
} from './request-fixtures';
import { askForRound, fourPass, runRounds } from './round-fixtures';
import { createLotsRequest, resetForSampling } from './start-sample-fixtures';

describe('the round of a request on the worklist', () => {
  const noDocument = { source: 'manual', sourceDocument: null } as const;

  beforeEach(resetForSampling);

  function reader(db: QualityReader['db'] = database.app): QualityReader {
    const { tenantId, id: userId, assignment } = clerk();
    return {
      ports,
      branchId: branchOf(home(), 0).id,
      db,
      resolver: database.resolver,
      auth: { tenantId, userId, assignment },
    };
  }

  async function roundsShown() {
    const { rows } = await readWorklist(reader(), {});
    return new Map(rows.map((row) => [row.requestId, [row.round, row.previousRequestId]]));
  }

  it('#2076 TC1 TC2 counts the rounds of the lot and names the request each one follows', async () => {
    const [first = '', second = ''] = await runRounds([fourPass, fourPass]);
    const third = await askForRound(second, 2);
    const otherLot = await createLotsRequest([{ lotCode: 'LOT-B', unitCount: 2 }], noDocument);
    const shown = await roundsShown();
    expect(shown.get(first)).toEqual([1, null]);
    expect(shown.get(second)).toEqual([2, first]);
    expect(shown.get(third)).toEqual([3, second]);
    expect(shown.get(otherLot)).toEqual([1, null]);
  });

  it('#2076 TC5 is round 1 for a request that follows an adjusted lot', async () => {
    const order = { module: 'production', type: 'production_order', id: 'MO-1', lineId: null };
    const { data: first } = await create(clerk(), outputBody({ sourceDocument: order }));
    const adjust = decisionBodyAt(1)(first.requestId, { action: 'adjust' });
    await decideWith(fakeStatusPort(), adjust);
    const again = outputBody({ sourceDocument: order, previousRequestId: first.requestId });
    const { data: second } = await create(clerk(), again);
    expect((await roundsShown()).get(second.requestId)).toEqual([1, first.requestId]);
  });

  it('#2076 TC1 reads the rounds of three lots with the statements of one', async () => {
    const counting = countingDatabase(database.appUrl, 2);
    const statementsNow = async () => {
      counting.reset();
      await readWorklist(reader(counting.db), {});
      return counting.statements();
    };
    try {
      await runRounds([fourPass, fourPass]);
      const oneLot = await statementsNow();
      await runRounds([fourPass, fourPass], { request: noDocument });
      await runRounds([fourPass, fourPass], { request: noDocument });
      expect(await statementsNow()).toBe(oneLot);
    } finally {
      await counting.end();
    }
  });
});
