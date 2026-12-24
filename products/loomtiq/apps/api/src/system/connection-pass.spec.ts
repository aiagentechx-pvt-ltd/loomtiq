import { Logger } from '@nestjs/common';
import { PermissionCatalogue } from '@loomtiq/auth';
import { ConnectionPass, type ConnectionJob } from './connection-pass';
import type { SystemEnv } from './system-caller';

const TENANT_A = '019e0000-0000-7000-8000-000000000a01';
const TENANT_B = '019e0000-0000-7000-8000-000000000b01';

const env: SystemEnv = {
  db: {} as SystemEnv['db'],
  catalogue: new PermissionCatalogue(),
  resolver: { resolve: () => Promise.resolve({ branchIds: [], companyIds: [] }) },
};
const purpose = { id: '019e0000-0000-7000-8000-0000000000f1', name: 'test job', keys: [] };

/** Each tenant has two connections. `work` runs for each, and `ran` keeps which. */
function passOver(work: (connectionId: string, pass: ConnectionPass) => Promise<void>) {
  const ran: string[] = [];
  const job: ConnectionJob = {
    purpose,
    connectionIds: ({ auth }) => Promise.resolve([`${auth.tenantId}/1`, `${auth.tenantId}/2`]),
    runConnection: async (_caller, { connectionId }) => {
      ran.push(connectionId);
      await work(connectionId, pass);
    },
  };
  const pass = new ConnectionPass(env, () => Promise.resolve([TENANT_A, TENANT_B]), job);
  return { pass, ran };
}

describe('a pass over the connections of every tenant', () => {
  it('#501 TC3 goes on after a connection that fails, and names it in the log', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { pass, ran } = passOver((connectionId) =>
      connectionId === `${TENANT_A}/1`
        ? Promise.reject(new Error('the folder is gone'))
        : Promise.resolve(),
    );

    await pass.runOnce();

    expect(ran).toEqual([`${TENANT_A}/1`, `${TENANT_A}/2`, `${TENANT_B}/1`, `${TENANT_B}/2`]);
    expect(error).toHaveBeenCalledExactlyOnceWith(
      `The pass failed for connection ${TENANT_A}/1 of tenant ${TENANT_A}. the folder is gone`,
    );
    error.mockRestore();
  });

  it('#501 TC3 takes no further connection after it is stopped', async () => {
    const { pass, ran } = passOver((_connectionId, running) => {
      running.stop();
      return Promise.resolve();
    });

    await pass.runOnce();
    await pass.runOnce();

    expect(ran).toEqual([`${TENANT_A}/1`]);
  });
});
