import { eq } from 'drizzle-orm';
import { uuidv7 } from '@loomtiq/db';
import { asUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import { decideDispositionCommand } from '../../application/decide-disposition';
import { disposition, inspectionRequest } from '../../infra/schema';
import { clerk } from './capture-fixtures';
import { branchOf, callerOf, database, home, type fakeStatusPort } from './request-fixtures';

/** Decides a request as the clerk, with inventory's status change stood in by the fake port. */
export async function decideWith(status: ReturnType<typeof fakeStatusPort>, body: unknown) {
  const branch = branchOf(home(), 0);
  const command = decideDispositionCommand({
    branchId: branch.id,
    companyId: branch.companyId,
    ports: { changeStockStatus: status.changeStockStatus },
  });
  return executeCommand(await callerOf(clerk()), command, body);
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
