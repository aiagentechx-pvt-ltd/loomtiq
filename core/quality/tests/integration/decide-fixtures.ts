import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser, type SeededUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { decideDispositionCommand } from '../../application/decide-disposition';
import { disposition, inspectionRequest } from '../../infra/schema';
import { clerk } from './capture-fixtures';
import {
  captureUnit,
  finishInspection,
  finishInspectionBody,
  finishPorts,
  finishUnit,
  finishUnitBody,
  startRunOf,
} from './finish-fixtures';
import { branchOf, callerOf, database, home, type fakeStatusPort } from './request-fixtures';

/** Decides a request as the clerk, unless told otherwise, with inventory's status change stood in by the fake port. */
export async function decideWith(
  status: ReturnType<typeof fakeStatusPort>,
  body: unknown,
  { user = clerk(), mayApprove = false }: { user?: SeededUser; mayApprove?: boolean } = {},
) {
  const branch = branchOf(home(), 0);
  const command = decideDispositionCommand({
    branchId: branch.id,
    companyId: branch.companyId,
    mayApprove,
    ports: status,
  });
  return executeCommand(await callerOf(user), command, body);
}

/** Makes the body of a release for a request at the given version; the overrides win. */
export function decisionBodyAt(expectedRequestVersion: number) {
  return (requestId: string, overrides: Record<string, unknown> = {}) => ({
    commandId: uuidv7(),
    requestId,
    expectedRequestVersion,
    action: 'release',
    ...overrides,
  });
}

/** Inspects every unit of a ready request, gives its lot this verdict, and returns the version it then has. */
export async function judgeLot(requestId: string, lotVerdict: 'pass' | 'fail'): Promise<number> {
  const { units } = await startRunOf(requestId, { minimumUnits: 1 });
  for (const unit of units) {
    await captureUnit(unit.id, lotVerdict === 'fail' ? 1 : 0);
    await finishUnit(finishUnitBody(unit.id));
  }
  const { data: finished } = await finishInspection(
    finishInspectionBody(requestId),
    finishPorts({ minimumUnits: 1, lotVerdict }),
  );
  return finished.version;
}

export const storedDispositions = (requestId: string) =>
  asUser(database, clerk(), (tx) =>
    tx.select().from(disposition).where(eq(disposition.requestId, requestId)),
  );

export async function storedInspectionRequest(requestId: string) {
  const rows = await asUser(database, clerk(), (tx) =>
    tx.select().from(inspectionRequest).where(eq(inspectionRequest.id, requestId)),
  );
  return rows[0];
}
