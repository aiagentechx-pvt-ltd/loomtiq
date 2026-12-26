import { inspectMoreAction, qualityDecisionErrors } from '@loomtiq/contracts';
import {
  defectBody,
  record,
  recordDefect,
  refusalBody,
  resultBody,
  voidBody,
  voidLine,
} from './capture-fixtures';
import { decideWith, decisionBodyAt, storedDispositions } from './decide-fixtures';
import {
  captureUnit,
  finishInspection,
  finishInspectionBody,
  finishPorts,
  finishUnit,
  finishUnitBody,
} from './finish-fixtures';
import { fakeStatusPort, home } from './request-fixtures';
import { fourPass, oneOfFourFails, runRounds } from './round-fixtures';
import {
  clerk,
  createLotsRequest,
  portsWithPlan,
  readRun,
  resetForSampling,
  sampleRowsOf,
  startBody,
  startWith,
  tenPercentPlan,
} from './start-sample-fixtures';

/** A request whose inspection is finished has been stored, started and finished. */
const FINISHED_VERSION = 3;

type Act = (unitId: string) => Promise<unknown>;

describe('asking for more units of a lot that failed', () => {
  beforeEach(resetForSampling);

  /** Another person of the branch than the clerk, who records everything unless told otherwise. */
  function secondPerson() {
    const [user] = home().users.branch;
    if (!user) {
      throw new Error('the fixture needs a user of the branch');
    }
    return user;
  }

  const bodyOf = (requestId: string) =>
    decisionBodyAt(FINISHED_VERSION)(requestId, { action: inspectMoreAction, furtherUnits: 4 });

  const askMore = (requestId: string, options: Parameters<typeof decideWith>[2]) =>
    decideWith(fakeStatusPort(), bodyOf(requestId), options);

  async function expectRefused(requestId: string, options: Parameters<typeof decideWith>[2]) {
    expect(await refusalBody(askMore(requestId, options))).toMatchObject({
      code: qualityDecisionErrors.secondPersonNeeded.code,
    });
    expect(await storedDispositions(requestId)).toEqual([]);
  }

  /** Judges a lot as failed. The act is done on its last unit, before the clerk finishes what is open. */
  async function failedLotWith(act: Act, finisher = clerk()): Promise<string> {
    const requestId = await createLotsRequest([{ lotCode: 'LOT-A', unitCount: 40 }]);
    await startWith(portsWithPlan(tenPercentPlan), startBody(requestId));
    const unitIds = (await sampleRowsOf(requestId)).map((row) => row.inspectionUnitId);
    for (const unitId of unitIds) {
      await captureUnit(unitId, 1);
    }
    await act(unitIds.at(-1) ?? '');
    const { units } = await readRun(requestId);
    const openIds = units
      .filter((unit) => unit.sampleOrigin !== null && unit.state === 'open')
      .map((unit) => unit.inspectionUnitId);
    for (const unitId of openIds) {
      await finishUnit(finishUnitBody(unitId));
    }
    await finishInspection(finishInspectionBody(requestId), finishPorts({ lotVerdict: 'fail' }), {
      user: finisher,
    });
    return requestId;
  }

  it('#2063 TC1 is refused to a person who may not approve', async () => {
    const [requestId = ''] = await runRounds([oneOfFourFails]);
    await expectRefused(requestId, { user: secondPerson(), mayApprove: false });
  });

  const piecesBody = (unitId: string) =>
    resultBody(unitId, { characteristicCode: 'pieces', value: { value: '2', unit: 'H87' } });
  const asSecond = () => ({ user: secondPerson() });
  const acts: [string, Act][] = [
    ['a measurement', (unitId) => record(piecesBody(unitId), asSecond())],
    ['a defect', (unitId) => recordDefect(defectBody(unitId), asSecond())],
    [
      'the void of a measurement',
      async (unitId) => {
        const { data: line } = await record(piecesBody(unitId));
        await voidLine(voidBody(unitId, line.lineId ?? ''), asSecond());
      },
    ],
    [
      'the void of a defect',
      async (unitId) => {
        const { data: line } = await recordDefect(defectBody(unitId));
        const body = voidBody(unitId, line.lineId ?? '', { lineKind: 'defect' });
        await voidLine(body, asSecond());
      },
    ],
    [
      'the finish of a unit',
      (unitId) => finishUnit(finishUnitBody(unitId), finishPorts(), asSecond()),
    ],
  ];

  it.each(acts)('#2063 TC2 is refused to an approver who recorded %s', async (_what, act) => {
    const requestId = await failedLotWith(act);
    await expectRefused(requestId, { user: secondPerson(), mayApprove: true });
  });

  it('#2063 TC2 is refused to an approver who finished the inspection', async () => {
    const requestId = await failedLotWith(() => Promise.resolve(), secondPerson());
    await expectRefused(requestId, { user: secondPerson(), mayApprove: true });
  });

  it('#2063 TC3 TC7 is accepted once from an approver who recorded nothing', async () => {
    const [requestId = ''] = await runRounds([oneOfFourFails]);
    const body = bodyOf(requestId);
    const approver = { user: secondPerson(), mayApprove: true };
    const { data: decided } = await decideWith(fakeStatusPort(), body, approver);
    expect(decided.followUpRequestId).not.toBeNull();
    expect((await decideWith(fakeStatusPort(), body, approver)).data).toEqual(decided);
    expect(await storedDispositions(requestId)).toHaveLength(1);
  });

  it('#2063 TC4 needs no approval for a lot that passed', async () => {
    const [requestId = ''] = await runRounds([fourPass]);
    await askMore(requestId, { user: clerk(), mayApprove: false });
    expect(await storedDispositions(requestId)).toHaveLength(1);
  });

  it('#2063 TC5 is refused to a person who recorded only in an earlier round', async () => {
    const [, , third = ''] = await runRounds(
      [fourPass, fourPass, { ...fourPass, lotVerdict: 'fail' }],
      { finishers: [secondPerson()] },
    );
    await expectRefused(third, { user: secondPerson(), mayApprove: true });
  });
});
