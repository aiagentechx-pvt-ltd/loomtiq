import { captureErrors, inspectionErrors, type SamplingPlan } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { defectBody, record, recordDefect, refusalBody, resultBody } from './capture-fixtures';
import { decideWith, decisionBodyAt } from './decide-fixtures';
import { followUp, followUpBody, judgeAndAskForMore } from './follow-up-fixtures';
import { captureUnit } from './finish-fixtures';
import { create, fakeStatusPort, requestBody } from './request-fixtures';
import { fourPass, startAndJudge } from './round-fixtures';
import {
  createLotsRequest,
  clerk,
  portsWithPlan,
  resetForSampling,
  sampleRowsOf,
  snapshotOf,
  startBody,
  startWith,
  storedInspection,
  takeOutOfSample,
  tenPercentPlan,
  unitCode,
  unitsOf,
} from './start-sample-fixtures';

const eightUnits: SamplingPlan = { ...tenPercentPlan, minimum: 8 };
const oneLot = [{ lotCode: 'LOT-A', unitCount: 40 }];

describe('starting a further inspection of a lot', () => {
  beforeEach(resetForSampling);

  async function followUpOf(requestId: string): Promise<string> {
    const { data: made } = await followUp(followUpBody(requestId));
    return made.requestId;
  }

  const sampledIdsOf = async (requestId: string) =>
    (await sampleRowsOf(requestId)).map((row) => row.inspectionUnitId);

  /** Judges the sample of the first round, or its first units, and asks for more. */
  async function firstRound(
    plan: SamplingPlan | null,
    { furtherUnits = 5, lots = oneLot, judgedCount = 8 } = {},
  ): Promise<string> {
    const requestId = await createLotsRequest(lots);
    await startWith(portsWithPlan(plan), startBody(requestId));
    const sampled = await sampledIdsOf(requestId);
    const unitIds = (await unitsOf(requestId)).map((unit) => unit.id);
    const judged = sampled.length > 0 ? sampled : unitIds.slice(0, judgedCount);
    await judgeAndAskForMore(requestId, judged, { furtherUnits });
    return requestId;
  }

  async function startFurtherRound(requestId: string, ports = portsWithPlan(eightUnits)) {
    const followUpId = await followUpOf(requestId);
    await startWith(ports, startBody(followUpId));
    return followUpId;
  }

  const labelsOf = async (requestId: string) =>
    (await sampleRowsOf(requestId)).map((row) => row.label);

  it('#2059 TC1 keeps the standard and the parameters of the round before', async () => {
    const requestId = await firstRound(eightUnits);
    const tenantLimits = vi.fn(() => Promise.resolve({}));
    const tenantSampling = vi.fn(() => Promise.resolve({}));
    const ports = portsWithPlan(tenPercentPlan, { tenantLimits, tenantSampling });
    const followUpId = await startFurtherRound(requestId, ports);
    const first = await storedInspection(requestId);
    expect(await storedInspection(followUpId)).toMatchObject({
      standardCode: first?.standardCode,
      standardVersion: first?.standardVersion,
      packVersion: first?.packVersion,
      methodKey: first?.methodKey,
      methodVersion: first?.methodVersion,
      minimumUnits: first?.minimumUnits,
      paramsSnapshot: first?.paramsSnapshot,
    });
    expect(tenantLimits).not.toHaveBeenCalled();
    expect(tenantSampling).not.toHaveBeenCalled();
  });

  it('#2059 TC2 is refused with another standard', async () => {
    const followUpId = await followUpOf(await firstRound(eightUnits));
    const body = startBody(followUpId, { standardCode: 'another_standard' });
    expect(await refusalBody(startWith(portsWithPlan(eightUnits), body))).toMatchObject({
      code: inspectionErrors.standardFixedByRound.code,
      fields: [{ field: 'standardCode' }],
    });
  });

  it('#2059 TC3 TC8 picks the units asked for from those without a result', async () => {
    const requestId = await firstRound(eightUnits);
    const followUpId = await startFurtherRound(requestId);
    expect(await unitsOf(followUpId)).toHaveLength(40);
    const rows = await sampleRowsOf(followUpId);
    expect(rows.map((row) => row.origin)).toEqual(Array.from({ length: 5 }, () => 'plan'));
    const judged = await labelsOf(requestId);
    expect(rows.filter((row) => judged.includes(row.label))).toEqual([]);
    const { plan, tableRow } = await snapshotOf(requestId);
    expect(await snapshotOf(followUpId)).toEqual({
      plan,
      tableRow,
      round: 2,
      furtherUnits: 5,
      skipped: false,
      lots: [{ lotCode: null, lotSize: 32, targetSize: 5 }],
    });
  });

  it.each([
    ['the plan was manual', { ...tenPercentPlan, selection: 'manual' } satisfies SamplingPlan],
    ['there was no plan', null],
  ])('#2059 TC4 leaves the choice to the inspector when %s', async (_reason, plan) => {
    const followUpId = await startFurtherRound(await firstRound(plan));
    expect(await sampleRowsOf(followUpId)).toEqual([]);
    expect(await snapshotOf(followUpId)).toMatchObject({
      furtherUnits: 5,
      lots: [{ targetSize: 5 }],
    });
    const [first] = (await unitsOf(followUpId)).slice(8);
    await captureUnit(first?.id ?? '');
    expect(await sampleRowsOf(followUpId)).toMatchObject([{ origin: 'inspector' }]);
  });

  it('#2059 TC5 records nothing on a unit that has a result', async () => {
    const requestId = await firstRound(null);
    const followUpId = await startFurtherRound(requestId);
    const [judged] = await unitsOf(followUpId);
    const refused = { code: captureErrors.unitJudgedEarlier.code };
    const unitId = judged?.id ?? '';
    expect(await refusalBody(record(resultBody(unitId)))).toMatchObject(refused);
    expect(await refusalBody(recordDefect(defectBody(unitId)))).toMatchObject(refused);
    expect(await sampleRowsOf(followUpId)).toEqual([]);
  });

  it('#2059 TC6 chooses the standard again after another decision', async () => {
    const { data: first } = await create(clerk(), requestBody({ stockKeyId: uuidv7() }));
    const decision = decisionBodyAt(1)(first.requestId, { action: 'reject', reason: 'Torn' });
    await decideWith(fakeStatusPort(), decision);
    const followUpId = await followUpOf(first.requestId);
    const body = startBody(followUpId, { standardCode: 'another_standard' });
    expect(await refusalBody(startWith(portsWithPlan(null), body))).toMatchObject({
      fields: [{ field: 'standardCode', message: inspectionErrors.unknownStandard.message }],
    });
    await startWith(portsWithPlan(null), startBody(followUpId));
    expect((await storedInspection(followUpId))?.samplingSnapshot).toBeNull();
  });

  it('#2059 TC7 leaves out the units of both earlier rounds in the third', async () => {
    const first = await firstRound(eightUnits, { furtherUnits: 20 });
    const second = await startFurtherRound(first);
    await judgeAndAskForMore(second, await sampledIdsOf(second), { furtherUnits: 12 });
    const third = await startFurtherRound(second);
    expect(await snapshotOf(third)).toMatchObject({ round: 3, lots: [{ lotSize: 12 }] });
    const labels = [first, second, third].map(labelsOf);
    expect(new Set((await Promise.all(labels)).flat()).size).toBe(40);
  });

  it('#2059 TC8 adds no unit that receiving flagged', async () => {
    const flagged = vi.fn(() => Promise.resolve([]));
    const plan = { ...eightUnits, flaggedUnitsJoin: true };
    const requestId = await firstRound(plan);
    await startFurtherRound(requestId, portsWithPlan(plan, { receivingFindings: flagged }));
    expect(flagged).not.toHaveBeenCalled();
  });

  it('#2059 TC9 starts once for the same command', async () => {
    const followUpId = await followUpOf(await firstRound(eightUnits));
    const body = startBody(followUpId);
    const { data: started } = await startWith(portsWithPlan(eightUnits), body);
    expect((await startWith(portsWithPlan(eightUnits), body)).data).toEqual(started);
    expect(await sampleRowsOf(followUpId)).toHaveLength(5);
  });

  it('#2059 TC10 picks all that remain when fewer are left than asked for', async () => {
    const lots = [{ lotCode: 'LOT-A', unitCount: 10 }];
    const followUpId = await startFurtherRound(await firstRound(eightUnits, { lots }));
    expect(await sampledIdsOf(followUpId)).toHaveLength(2);
    expect(await snapshotOf(followUpId)).toMatchObject({
      furtherUnits: 5,
      lots: [{ targetSize: 2 }],
    });
  });

  it('#2059 TC10 finishes with all that remain when the inspector picks', async () => {
    const lots = [{ lotCode: 'LOT-A', unitCount: 10 }];
    const followUpId = await startFurtherRound(await firstRound(null, { lots }));
    const remaining = (await unitsOf(followUpId)).slice(8).map((unit) => unit.id);
    await judgeAndAskForMore(followUpId, remaining, { furtherUnits: 1 });
    expect((await storedInspection(followUpId))?.state).toBe('finished');
  });

  it('#2059 TC11 replaces a unit taken out with one that has no result, of any lot', async () => {
    const lots = [
      { lotCode: 'LOT-A', unitCount: 5 },
      { lotCode: 'LOT-B', unitCount: 5 },
    ];
    const requestId = await firstRound({ ...tenPercentPlan }, { lots, furtherUnits: 1 });
    const followUpId = await startFurtherRound(requestId);
    const [taken = ''] = await sampledIdsOf(followUpId);
    const { data: removed } = await takeOutOfSample(taken);
    const judged = await labelsOf(requestId);
    const replacement = (await sampleRowsOf(followUpId)).find(
      (row) => row.inspectionUnitId === removed.replacementUnitId,
    );
    const everyLabel = ['LOT-A', 'LOT-B'].flatMap((lotCode) =>
      [1, 2, 3, 4, 5].map((place) => unitCode(lotCode, place)),
    );
    expect(everyLabel).toContain(replacement?.label);
    expect(judged).not.toContain(replacement?.label);
  });

  /** What a created request says when it names the one it follows; it states no document. */
  const following = (previousRequestId: string) =>
    ({ source: 'manual', sourceDocument: null, previousRequestId }) as const;

  const refusedBecause = (message: string) => ({
    code: 'WRITE-001',
    fields: [{ field: 'previousRequestId', message }],
  });

  it('#2059 TC1 cannot be asked for by a created request, which may be for another lot', async () => {
    const requestId = await firstRound(eightUnits);
    const otherLot = requestBody({ stockKeyId: uuidv7(), ...following(requestId) });
    await expect(create(clerk(), otherLot)).rejects.toMatchObject(
      refusedBecause('Only the decision to inspect more units makes the request that follows it.'),
    );
  });

  it('#2059 TC1 cannot be made before the decision that asks for more units', async () => {
    const requestId = await createLotsRequest(oneLot);
    await startAndJudge(requestId, fourPass);
    const otherUnits = [{ lotCode: 'LOT-B', unitCount: 40 }];
    await expect(createLotsRequest(otherUnits, following(requestId))).rejects.toMatchObject(
      refusedBecause('Only a decided request can be followed.'),
    );
  });

  it('#2059 TC1 cannot follow a request the branch does not have', async () => {
    const unknown = requestBody({ stockKeyId: uuidv7(), ...following(uuidv7()) });
    await expect(create(clerk(), unknown)).rejects.toMatchObject(
      refusedBecause('The branch has no such request to follow.'),
    );
  });
});
