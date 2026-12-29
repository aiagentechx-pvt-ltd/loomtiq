import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { inspectMoreAction } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand, type CommandDefinition } from '@loomtiq/write';
import { createFollowUpRequest } from '../../application/follow-up-request';
import { insertDisposition, markRequestDecided } from '../../infra/disposition-repository';
import { inspectionRequest } from '../../infra/schema';
import { clerk } from './capture-fixtures';
import {
  captureUnit,
  finishInspection,
  finishInspectionBody,
  finishUnit,
  finishUnitBody,
} from './finish-fixtures';
import { branchOf, callerOf, database, home, ports, stampFor } from './request-fixtures';

type FollowUpPorts = Parameters<typeof createFollowUpRequest>[1]['ports'];

const followUpSchema = z.object({ commandId: z.uuid(), requestId: z.uuid() });
const followUpResultSchema = z.object({ requestId: z.uuid(), state: z.string() });
type FollowUpInput = z.infer<typeof followUpSchema>;

export function followUpBody(requestId: string): FollowUpInput {
  return { commandId: uuidv7(), requestId };
}

/** Runs the follow-up function in a command of its own, as the decision does inside its own. */
export async function followUp(body: FollowUpInput, extraPorts: Partial<FollowUpPorts> = {}) {
  const { id: branchId, companyId } = branchOf(home(), 0);
  const command: CommandDefinition<FollowUpInput, z.infer<typeof followUpResultSchema>> = {
    module: 'quality',
    name: 'follow_up_fixture',
    permission: { kind: 'catalogue', key: 'quality.request.save' },
    schema: followUpSchema,
    commandId: (input) => input.commandId,
    resultSchema: followUpResultSchema,
    handle: async (session) => {
      const factory = { branchId, companyId, ports: { ...ports, ...extraPorts } };
      const { requestId, state, auditedRow } = await createFollowUpRequest(
        session,
        factory,
        session.input.requestId,
      );
      return { result: { requestId, state }, auditedRows: [auditedRow] };
    },
  };
  return executeCommand(await callerOf(clerk()), command, body);
}

/** Inspects and finishes these units, finishes the inspection and decides the request `inspect_more`. */
export async function judgeAndAskForMore(
  requestId: string,
  unitIds: readonly string[],
  { furtherUnits, defects = 0 }: { furtherUnits: number; defects?: number },
): Promise<void> {
  for (const unitId of unitIds) {
    await captureUnit(unitId, defects);
    await finishUnit(finishUnitBody(unitId));
  }
  await finishInspection(finishInspectionBody(requestId));
  await askForMore(requestId, furtherUnits);
}

/** Decides a request `inspect_more`, as the decision command will, without making the follow-up. */
export async function askForMore(requestId: string, furtherUnits: number): Promise<void> {
  await asUser(database, clerk(), async (tx) => {
    const [request] = await tx
      .select({ id: inspectionRequest.id, version: inspectionRequest.version })
      .from(inspectionRequest)
      .where(eq(inspectionRequest.id, requestId));
    if (!request) {
      throw new Error(`There is no request ${requestId} to decide.`);
    }
    const stamp = stampFor(home());
    await insertDisposition(tx, stamp, {
      id: uuidv7(),
      branchId: branchOf(home(), 0).id,
      requestId,
      action: inspectMoreAction,
      state: 'recorded',
      reason: 'Not sure yet',
      movementId: null,
      decidedByName: 'Decider',
      decidedOn: null,
      furtherUnits,
    });
    await markRequestDecided(tx, request, { ...stamp, version: request.version + 1 });
  });
}
