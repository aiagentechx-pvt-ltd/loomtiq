import type { SeededUser } from '@loomtiq/testing';
import { askForMore, followUp, followUpBody } from './follow-up-fixtures';
import {
  captureUnit,
  finishInspection,
  finishInspectionBody,
  finishPorts,
  finishUnit,
  finishUnitBody,
} from './finish-fixtures';
import {
  clerk,
  createLotsRequest,
  portsWithPlan,
  readRun,
  sampleRowsOf,
  startBody,
  startWith,
  tenPercentPlan,
} from './start-sample-fixtures';

/** What a round found: the defects of each unit it judges, and the verdict of the lot. */
interface Round {
  readonly defects: readonly number[];
  readonly lotVerdict?: 'pass' | 'fail';
}

export const oneOfFourFails: Round = { defects: [1, 0, 0, 0], lotVerdict: 'fail' };
export const fourPass: Round = { defects: [0, 0, 0, 0] };

/** Judges the sample, or for a round without one the next units without a result, and finishes the lot. */
async function judge(
  requestId: string,
  { defects, lotVerdict = 'pass' }: Round,
  finisher: SeededUser,
) {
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
  await finishInspection(finishInspectionBody(requestId), finishPorts({ lotVerdict }), {
    user: finisher,
  });
}

/** Starts the inspection of a request and judges its round. */
export async function startAndJudge(
  requestId: string,
  round: Round,
  {
    plan = tenPercentPlan,
    finisher = clerk(),
  }: { plan?: Parameters<typeof portsWithPlan>[0]; finisher?: SeededUser | undefined } = {},
): Promise<void> {
  await startWith(portsWithPlan(plan), startBody(requestId));
  await judge(requestId, round, finisher);
}

/** Decides a request `inspect_more` and makes the request that follows it. */
export async function askForRound(requestId: string, furtherUnits: number): Promise<string> {
  await askForMore(requestId, furtherUnits);
  const { data: made } = await followUp(followUpBody(requestId));
  return made.requestId;
}

/** Runs these rounds one after the other on one lot of 40 units; returns the request of each. */
export async function runRounds(
  rounds: readonly Round[],
  {
    plan = tenPercentPlan,
    request,
    finishers = [],
  }: {
    plan?: Parameters<typeof portsWithPlan>[0];
    request?: Parameters<typeof createLotsRequest>[1];
    /** Who finishes the inspection of each round; the clerk where none is named. */
    finishers?: readonly SeededUser[];
  } = {},
): Promise<string[]> {
  const requestIds: string[] = [];
  for (const [place, round] of rounds.entries()) {
    const previousId = requestIds.at(-1);
    const requestId = previousId
      ? await askForRound(previousId, round.defects.length)
      : await createLotsRequest([{ lotCode: 'LOT-A', unitCount: 40 }], request);
    await startAndJudge(requestId, round, { plan, finisher: finishers[place] });
    requestIds.push(requestId);
  }
  return requestIds;
}
