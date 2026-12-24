import { adaptersSchema, connectionsSchema } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, type SeededUser } from '@loomtiq/testing';
import { testConnection } from '../../application/connection-test';
import {
  readAdapters,
  readConnections,
  type IntegrationReadCaller,
} from '../../application/read-connections';
import type { IntegrationAdapter } from '../../index';
import {
  administrator,
  connectBranch,
  installed,
  refusalOf,
  storedConnection,
  switchFlow,
} from './connection-fixture';
import { branchOf, database, home } from './setup-fixture';
import { testAdapter } from './test-adapter';

function reader(
  user: SeededUser = administrator(),
  adapter: IntegrationAdapter = testAdapter(),
): IntegrationReadCaller {
  const codes = new Map(home().branches.map((branch) => [branch.id, branch.code]));
  return {
    db: database.app,
    auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
    resolver: database.resolver,
    ports: { ...installed(adapter), branchCodes: () => Promise.resolve(codes) },
  };
}

const auditCount = () => asUser(database, administrator(), (tx) => tx.$count(auditEntryProbe));

describe('reading connections', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#494 TC7 lists every connection for a person of all branches, by name, with its flows', async () => {
    await connectBranch({ name: 'Connection B' });
    const { connectionId } = await connectBranch({}, branchOf(home(), 1));
    await switchFlow({ connectionId, flowKey: 'transfer', state: 'on' });

    const { rows } = connectionsSchema.parse(await readConnections(reader()));

    expect(rows.map(({ name }) => name)).toEqual(['Connection A', 'Connection B']);
    expect(rows[0]).toMatchObject({
      connectionId,
      version: 2,
      branch: { id: branchOf(home(), 1), code: home().branches[1]?.code },
      flows: [
        { flowKey: 'goods_receipt', state: 'off', switchedOnAt: null },
        { flowKey: 'transfer', state: 'on', switchedOnAt: expect.any(String) },
        { flowKey: 'adjustment', state: 'off', switchedOnAt: null },
      ],
    });
  });

  it('#494 TC7 lists only the connection of their branch for a branch user', async () => {
    await connectBranch();
    await connectBranch({ name: 'Connection B' }, branchOf(home(), 1));

    const { rows } = await readConnections(reader(home().users.branch[0]));

    expect(rows.map(({ branch }) => branch.id)).toEqual([branchOf(home())]);
  });

  it('#494 TC7 lists the installed adapters with their forms', () => {
    const { rows } = adaptersSchema.parse(readAdapters(installed(testAdapter())));

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      adapterKey: 'adapter_a',
      settingFields: [{ key: 'folder', required: true }],
    });
  });
});

describe('testing a connection', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it.each([
    {
      answer: 'ok',
      test: () => Promise.resolve([{ key: 'folder', result: 'ok' as const, message: null }]),
      steps: [{ key: 'folder', result: 'ok', message: null }],
    },
    {
      answer: 'an error',
      test: () => Promise.reject(new Error('The folder is not there.')),
      steps: [{ key: 'connection_test', result: 'failed', message: 'The folder is not there.' }],
    },
  ])(
    '#494 TC6 answers the steps and stores nothing when the adapter gives $answer',
    async ({ test, steps }) => {
      const { connectionId } = await connectBranch();
      const connectedRow = await storedConnection(connectionId);
      const audited = await auditCount();

      const tested = await testConnection(
        reader(administrator(), testAdapter({ test })),
        connectionId,
      );

      expect(tested.steps).toEqual(steps);
      expect(await storedConnection(connectionId)).toEqual(connectedRow);
      expect(await auditCount()).toBe(audited);
    },
  );

  it('#494 TC6 gives the adapter the stored settings and the sandbox switch', async () => {
    const { connectionId } = await connectBranch({ sandbox: false });
    const test = vi.fn(() =>
      Promise.resolve([{ key: 'folder', result: 'ok' as const, message: null }]),
    );

    await testConnection(reader(administrator(), testAdapter({ test })), connectionId);

    expect(test).toHaveBeenCalledWith(
      { tenantId: home().id, connectionId, settings: { folder: 'outbound' }, sandbox: false },
      expect.any(AbortSignal),
    );
  });

  it('#494 TC6 refuses a connection that is not in the scope', async () => {
    const { connectionId } = await connectBranch({}, branchOf(home(), 1));

    for (const [user, id] of [
      [home().users.branch[0], connectionId],
      [administrator(), uuidv7()],
    ] as const) {
      expect(await refusalOf(testConnection(reader(user), id))).toMatchObject({
        code: 'connection_not_found',
      });
    }
  });
});
