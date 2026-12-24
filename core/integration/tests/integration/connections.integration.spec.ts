import { AuthErrorCode } from '@loomtiq/auth';
import type { EditConnectionInput, SetConnectionStateInput } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import type { SeededUser } from '@loomtiq/testing';
import {
  createConnectionCommand,
  editConnectionCommand,
  setConnectionStateCommand,
  type ConnectionResult,
} from '../../application/connections';
import { switchFlowCommand } from '../../application/switch-flow';
import {
  auditedChanges,
  connectBranch,
  installed,
  newConnection,
  refusalOf,
  run,
  storedConnection,
  storedFlows,
  switchFlow,
} from './connection-fixture';
import { branchOf, database, home } from './setup-fixture';
import { FOLDER_MISSING, testAdapter } from './test-adapter';

type Connected = Pick<ConnectionResult, 'connectionId' | 'version'>;

const adapterPorts = installed(testAdapter());

const create = (body: unknown, branchId = branchOf(home())) =>
  run(createConnectionCommand({ branchId, ports: adapterPorts }), body);

const editOf = (
  connection: Connected,
  changes: Partial<EditConnectionInput> = {},
): EditConnectionInput => ({
  commandId: uuidv7(),
  connectionId: connection.connectionId,
  version: connection.version,
  name: 'Connection A',
  settings: { folder: 'outbound' },
  sandbox: true,
  retryWaitsMinutes: [5, 15, 60],
  sendsInParallelMax: 1,
  adapterTimeoutSeconds: 60,
  ...changes,
});

const edit = (input: EditConnectionInput) =>
  run(editConnectionCommand({ ports: adapterPorts }), input);

const setState = (connection: Connected, state: SetConnectionStateInput['state']) =>
  run(setConnectionStateCommand(), {
    commandId: uuidv7(),
    connectionId: connection.connectionId,
    version: connection.version,
    state,
  });

describe('connecting a branch', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#494 TC1 stores the connection with every flow of its adapter off, and audits each row', async () => {
    const { connectionId, version } = await connectBranch();

    expect(version).toBe(1);
    expect(await storedConnection(connectionId)).toMatchObject({
      branchId: branchOf(home()),
      state: 'active',
      sandbox: true,
      retryWaitsMinutes: [5, 15, 60],
    });
    const flows = await storedFlows(connectionId);
    expect(flows.map(({ flowKey, state, switchedOnAt }) => [flowKey, state, switchedOnAt])).toEqual(
      [
        ['adjustment', 'off', null],
        ['goods_receipt', 'off', null],
        ['transfer', 'off', null],
      ],
    );
    expect(await auditedChanges(connectionId)).toContainEqual({
      field: 'setting_folder',
      before: null,
      after: 'outbound',
    });
    for (const flow of flows) {
      expect(await auditedChanges(flow.id)).toContainEqual({
        field: 'state',
        before: null,
        after: 'off',
      });
    }
  });

  it.each([
    {
      refused: 'an adapter that is not installed',
      changes: { adapterKey: 'adapter_z' },
      code: 'adapter_unknown',
      field: 'adapterKey',
    },
    {
      refused: 'a missing setting',
      changes: { settings: {} },
      code: 'adapter_settings_invalid',
      field: 'settings.folder',
    },
  ])('#494 TC2 refuses $refused', async ({ changes, code, field }) => {
    const refusal = await refusalOf(create(newConnection(changes)));

    expect(refusal.code).toBe(code);
    expect(refusal.fields?.map((refused) => refused.field)).toEqual([field]);
  });

  it('#494 TC2 says why the adapter refused a setting', async () => {
    const { fields } = await refusalOf(create(newConnection({ settings: {} })));

    expect(fields?.[0]?.message).toContain(FOLDER_MISSING);
  });

  it('#494 TC2 refuses a second connection of a branch', async () => {
    await connectBranch();

    expect(await refusalOf(connectBranch({ name: 'Connection B' }))).toMatchObject({
      code: 'branch_has_connection',
    });
  });

  it('#494 TC2 refuses a name that another connection has', async () => {
    await connectBranch();

    expect(await refusalOf(connectBranch({}, branchOf(home(), 1)))).toMatchObject({
      code: 'connection_name_taken',
    });
  });

  it('#494 TC2 refuses a branch outside the scope', async () => {
    const [branchUser] = home().users.branch;
    const command = createConnectionCommand({
      branchId: branchOf(home(), 1),
      ports: adapterPorts,
    });

    await expect(run(command, newConnection(), { user: branchUser })).rejects.toMatchObject({
      code: AuthErrorCode.outsideScope,
    });
  });

  it('#494 TC2 refuses a person without the permission', async () => {
    const command = createConnectionCommand({ branchId: branchOf(home()), ports: adapterPorts });

    await expect(
      run(command, newConnection(), { granted: ['integration.connection.view'] }),
    ).rejects.toMatchObject({ code: AuthErrorCode.missingPermission });
  });

  it('#494 TC5 answers a repeated command with the stored result and refuses other content', async () => {
    const body = newConnection();
    const first = await create(body);

    expect(await create(body)).toEqual(first);
    expect(await refusalOf(create({ ...body, sandbox: false }))).toMatchObject({
      code: 'idempotency_conflict',
    });
  });
});

describe('changing a connection', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#494 TC3 stores an edit and audits only what changed', async () => {
    const connected = await connectBranch();

    const edited = await edit(editOf(connected, { sandbox: false, settings: { folder: 'live' } }));

    expect(edited.version).toBe(2);
    expect(await storedConnection(connected.connectionId)).toMatchObject({
      version: 2,
      sandbox: false,
      settings: { folder: 'live' },
    });
    const changes = (await auditedChanges(connected.connectionId)).filter(
      ({ before }) => before !== null,
    );
    expect(changes).toHaveLength(2);
    expect(changes).toContainEqual({ field: 'sandbox', before: true, after: false });
    expect(changes).toContainEqual({
      field: 'setting_folder',
      before: 'outbound',
      after: 'live',
    });
  });

  it('#494 TC3 refuses an edit that was opened before another one was saved', async () => {
    const connected = await connectBranch();
    await edit(editOf(connected, { sendsInParallelMax: 2 }));

    expect(await refusalOf(edit(editOf(connected, { sendsInParallelMax: 3 })))).toMatchObject({
      code: 'connection_changed',
    });
    expect(await refusalOf(setState(connected, 'paused'))).toMatchObject({
      code: 'connection_changed',
    });
  });

  it('#494 TC2 refuses an edit that takes the name of another connection', async () => {
    await connectBranch();
    const other = await connectBranch({ name: 'Connection B' }, branchOf(home(), 1));

    expect(await refusalOf(edit(editOf(other)))).toMatchObject({ code: 'connection_name_taken' });
  });

  it('#494 TC2 refuses an edit once the adapter is no longer installed', async () => {
    const connected = await connectBranch();
    const withoutAdapter = editConnectionCommand({ ports: installed() });

    expect(await refusalOf(run(withoutAdapter, editOf(connected)))).toMatchObject({
      code: 'adapter_unknown',
    });
  });

  it.each([
    {
      change: 'an edit',
      send: (connected: Connected, user: SeededUser | undefined) =>
        run(editConnectionCommand({ ports: adapterPorts }), editOf(connected), { user }),
    },
    {
      change: 'a pause',
      send: ({ connectionId, version }: Connected, user: SeededUser | undefined) =>
        run(
          setConnectionStateCommand(),
          { commandId: uuidv7(), connectionId, version, state: 'paused' },
          { user },
        ),
    },
    {
      change: 'a switch of a flow',
      send: ({ connectionId }: Connected, user: SeededUser | undefined) =>
        run(
          switchFlowCommand({ ports: adapterPorts }),
          { commandId: uuidv7(), connectionId, flowKey: 'transfer', state: 'on' },
          { user },
        ),
    },
  ])('#494 TC2 finds no connection outside the scope for $change', async ({ send }) => {
    const connected = await connectBranch({}, branchOf(home(), 1));
    const [branchUser] = home().users.branch;

    expect(await refusalOf(send(connected, branchUser))).toMatchObject({
      code: 'connection_not_found',
    });
  });

  it('#494 TC5 answers a repeated edit with its result, although the version has moved on', async () => {
    const input = editOf(await connectBranch(), { sendsInParallelMax: 2 });
    const first = await edit(input);

    expect(await edit(input)).toEqual(first);
  });

  it('#494 TC3 pauses and resumes a connection', async () => {
    const connected = await connectBranch();

    const paused = await setState(connected, 'paused');
    expect(await storedConnection(connected.connectionId)).toMatchObject({ state: 'paused' });
    expect(await auditedChanges(connected.connectionId)).toContainEqual({
      field: 'state',
      before: 'active',
      after: 'paused',
    });

    await setState(paused, 'active');
    expect(await storedConnection(connected.connectionId)).toMatchObject({
      state: 'active',
      version: 3,
    });
  });
});

describe('switching a flow', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const transferOf = async (connectionId: string) =>
    (await storedFlows(connectionId)).find(({ flowKey }) => flowKey === 'transfer');

  it('#494 TC4 stores the instant of the switch, audits it and raises the version of the connection', async () => {
    const { connectionId } = await connectBranch();

    const { version } = await switchFlow({ connectionId, flowKey: 'transfer', state: 'on' });

    const stored = await transferOf(connectionId);
    expect(stored).toMatchObject({ state: 'on', version: 2 });
    expect(stored?.switchedOnAt).toEqual(stored?.updatedAt);
    expect(version).toBe(2);
    expect(await auditedChanges(stored?.id ?? '')).toContainEqual({
      field: 'state',
      before: 'off',
      after: 'on',
    });
  });

  it('#494 TC4 keeps the instant while the flow is paused, resumed and switched off', async () => {
    const { connectionId } = await connectBranch();
    const flow = { connectionId, flowKey: 'transfer' as const };
    await switchFlow({ ...flow, state: 'on' });
    const switchedOnAt = (await transferOf(connectionId))?.switchedOnAt;

    for (const state of ['paused', 'on', 'off'] as const) {
      await switchFlow({ ...flow, state });
      expect(await transferOf(connectionId)).toMatchObject({ state, switchedOnAt });
    }
  });

  it('#494 TC4 stores a new instant when the flow was off in between', async () => {
    const { connectionId } = await connectBranch();
    const flow = { connectionId, flowKey: 'transfer' as const };
    await switchFlow({ ...flow, state: 'on' });
    const first = (await transferOf(connectionId))?.switchedOnAt;
    await switchFlow({ ...flow, state: 'off' });

    await switchFlow({ ...flow, state: 'on' });

    const second = (await transferOf(connectionId))?.switchedOnAt;
    expect(second?.getTime()).toBeGreaterThan(first?.getTime() ?? Infinity);
  });

  it.each(['on', 'paused', 'off'] as const)(
    '#494 TC4 refuses to switch a flow the adapter lacks to %s',
    async (state) => {
      const { connectionId } = await connectBranch();

      expect(
        await refusalOf(switchFlow({ connectionId, flowKey: 'status_change', state })),
      ).toMatchObject({ code: 'flow_not_supported' });
    },
  );

  it('#494 TC4 switches on a flow the adapter learned after the branch was connected', async () => {
    const { connectionId } = await connectBranch();
    const { capabilities } = testAdapter();
    const newer = testAdapter({ capabilities: { ...capabilities, flows: ['status_change'] } });

    await switchFlow({ connectionId, flowKey: 'status_change', state: 'on' }, newer);

    expect(await storedFlows(connectionId)).toContainEqual(
      expect.objectContaining({ flowKey: 'status_change', state: 'on' }),
    );
  });

  it('#494 TC4 switches off a flow the adapter learned later, which was never on', async () => {
    const { connectionId } = await connectBranch();
    const { capabilities } = testAdapter();
    const newer = testAdapter({ capabilities: { ...capabilities, flows: ['status_change'] } });

    await switchFlow({ connectionId, flowKey: 'status_change', state: 'off' }, newer);

    expect(await storedFlows(connectionId)).toContainEqual(
      expect.objectContaining({ flowKey: 'status_change', state: 'off', switchedOnAt: null }),
    );
  });

  it('#494 TC4 pauses a flow after its adapter was removed', async () => {
    const { connectionId } = await connectBranch();
    const flow = { connectionId, flowKey: 'transfer' as const };
    await switchFlow({ ...flow, state: 'on' });

    await switchFlow({ ...flow, state: 'paused' }, testAdapter({ key: 'adapter_z' }));

    expect(await transferOf(connectionId)).toMatchObject({ state: 'paused' });
  });
});
