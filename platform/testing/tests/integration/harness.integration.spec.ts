import { migrationOwnerRole, readSessionSetting, uuidv7 } from '@loomtiq/db';
import {
  applyOrgSeed,
  asEndpoint,
  asUser,
  countingDatabase,
  createTestIssuer,
  expectCheckViolation,
  OrgSchemaMissingError,
  RejectedTestTokenError,
  useTestDatabase,
} from '../../src';
import { workerDatabaseName } from '../../src/database.sql-escape';
import {
  countRows,
  createdByIds,
  currentDatabase,
  deleteAuditEntry,
  dropOrgTables,
  branchNames,
  insertAuditAdmin,
  insertAuditEntry,
  insertLot,
  insertLotAdmin,
  insertLotAsApp,
  installOrgTables,
  installProbeTables,
  maxVersion,
  readLot,
  schemaExists,
  selectLotNames,
  selectOne,
  tableOwner,
  tryAuditMutation,
  tryProbeTruncate,
  updateAuditEntry,
  type AuditProbeRow,
} from '../probes.sql-escape';

const database = useTestDatabase();

beforeAll(async () => {
  await installProbeTables(database.adminUrl);
});

describe('worker database', () => {
  it('clones the configured server and migrates master data and audit', async () => {
    const configured = process.env.MIGRATION_DATABASE_URL;
    expect(configured).toBeTruthy();
    const name = await currentDatabase(database.adminUrl);
    expect(name).toBe(workerDatabaseName());
    expect(name).not.toBe('loomtiq');
    expect(name.startsWith('loomtiq_testing_')).toBe(true);
    const admin = new URL(database.adminUrl);
    const migration = new URL(configured ?? '');
    expect(admin.hostname).toBe(migration.hostname);
    expect(await schemaExists(database.adminUrl, 'master_data')).toBe(true);
    expect(await schemaExists(database.adminUrl, 'audit')).toBe(true);
    expect(await tableOwner(database.adminUrl, 'audit', 'audit_entry')).toBe(
      migrationOwnerRole('audit'),
    );
  });
});

describe('reset', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('clears a probe row and leaves truncate to the superuser', async () => {
    const row = probeLot(0);
    await insertLotAdmin(database.adminUrl, row);
    expect(await countRows(database.adminUrl, 'testing_probe', 'lot')).toBe(1);
    expect(await tryProbeTruncate(database.appUrl)).toBe('42501');
    expect(await countRows(database.adminUrl, 'testing_probe', 'lot')).toBe(1);
    await database.reset();
    expect(await countRows(database.adminUrl, 'testing_probe', 'lot')).toBe(0);
  });

  it('starts the next test from an empty table', async () => {
    expect(await countRows(database.adminUrl, 'testing_probe', 'lot')).toBe(0);
  });
});

describe('app role', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('sees nothing and cannot insert until the scoped transaction sets the tenant', async () => {
    const own = probeLot(0);
    const hidden = probeLot(1);
    await insertLotAdmin(database.adminUrl, own);
    await insertLotAdmin(database.adminUrl, hidden);
    expect(await selectLotNames(database.appUrl)).toEqual([]);
    await expect(insertLotAsApp(database.appUrl, probeLot(0))).rejects.toMatchObject({
      code: '42501',
    });

    const user = database.fixture.tenants[0]?.users.corporate;
    if (!user) {
      throw new Error('fixture is missing corporate');
    }
    await asUser(database, user, async (tx) => {
      expect(await readSessionSetting(tx, 'app.tenant_id')).toBe(user.tenantId);
      expect(await readSessionSetting(tx, 'app.user_id')).toBe(user.id);
      expect((await readLot(tx, own.id))?.name).toBe('probe');
      expect(await readLot(tx, hidden.id)).toBeUndefined();
    });
  });
});

describe('org seed', () => {
  it('writes both tenants and refuses a database without the org tables', async () => {
    await installOrgTables(database.adminUrl);
    await database.reset();
    const graph = database.fixture;
    await applyOrgSeed(database.adminUrl, graph);
    expect(await countRows(database.adminUrl, 'org', 'company')).toBe(4);
    expect(await countRows(database.adminUrl, 'org', 'branch')).toBe(4);
    expect(await maxVersion(database.adminUrl, 'org', 'company')).toBe(1);
    await applyOrgSeed(database.adminUrl, graph);
    expect(await countRows(database.adminUrl, 'org', 'company')).toBe(4);
    expect(await countRows(database.adminUrl, 'org', 'branch')).toBe(4);
    expect(await maxVersion(database.adminUrl, 'org', 'company')).toBe(2);
    expect(await maxVersion(database.adminUrl, 'org', 'branch')).toBe(2);

    const north = graph.tenants[0];
    const south = graph.tenants[1];
    if (!north || !south) {
      throw new Error('fixture needs two tenants');
    }
    const createdBy = [
      ...(await createdByIds(database.adminUrl, 'company')),
      ...(await createdByIds(database.adminUrl, 'branch')),
    ];
    expect(new Set(createdBy)).toEqual(
      new Set([north.users.corporate.id, south.users.corporate.id]),
    );
    const visible = await asUser(database, north.users.corporate, (tx) => branchNames(tx));
    expect(visible.slice().sort()).toEqual(
      ['Branch A1', 'Branch A2'].sort(),
    );

    await dropOrgTables(database.adminUrl);
    await expect(applyOrgSeed(database.adminUrl, graph)).rejects.toBeInstanceOf(
      OrgSchemaMissingError,
    );
    await installOrgTables(database.adminUrl);
  });
});

describe('endpoint', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('rejects a foreign issuer and returns only the caller row', async () => {
    const caller = database.fixture.tenants[0]?.users.corporate;
    const other = database.fixture.tenants[1]?.users.corporate;
    const callerTenant = database.fixture.tenants[0];
    const otherTenant = database.fixture.tenants[1];
    if (!caller || !other || !callerTenant || !otherTenant) {
      throw new Error('fixture needs two corporate users');
    }
    const foreign = await createTestIssuer();
    const foreignToken = await foreign.issueAccessToken({
      id: caller.id,
      tenantId: caller.tenantId,
      email: caller.email,
    });
    await expect(
      asEndpoint(database, caller, async () => undefined, foreignToken),
    ).rejects.toBeInstanceOf(RejectedTestTokenError);

    const ownBranch = callerTenant.branches[0]?.id;
    const hiddenBranch = otherTenant.branches[0]?.id;
    if (!ownBranch || !hiddenBranch) {
      throw new Error('fixture is missing a branch');
    }
    const ownId = uuidv7();
    const hiddenId = uuidv7();
    await asUser(database, caller, (tx) =>
      insertLot(tx, {
        id: ownId,
        tenantId: callerTenant.id,
        branchId: ownBranch,
        name: 'own',
      }),
    );
    await asUser(database, other, (tx) =>
      insertLot(tx, {
        id: hiddenId,
        tenantId: otherTenant.id,
        branchId: hiddenBranch,
        name: 'hidden',
      }),
    );
    expect(
      await asEndpoint(database, caller, (call) => readLot(call.tx, hiddenId)),
    ).toBeUndefined();
    const seen = await asEndpoint(database, caller, async (call) => {
      expect(call.auth.tenantId).toBe(caller.tenantId);
      expect(call.auth.userId).toBe(caller.id);
      return readLot(call.tx, ownId);
    });
    expect(seen?.name).toBe('own');
  });
});

describe('audit append-only', () => {
  it('blocks app mutations and still lets reset clear audit_entry', async () => {
    await database.reset();
    const user = database.fixture.tenants[0]?.users.corporate;
    if (!user) {
      throw new Error('fixture is missing corporate');
    }
    await insertAuditAdmin(database.adminUrl, auditRow(user.tenantId, user.id));
    expect(await tryAuditMutation(database.adminUrl, 'update')).toBe('55000');
    expect(await tryAuditMutation(database.adminUrl, 'delete')).toBe('55000');
    expect(await countRows(database.adminUrl, 'audit', 'audit_entry')).toBe(1);
    expect(await tryAuditMutation(database.appUrl, 'update')).toBe('42501');
    expect(await tryAuditMutation(database.appUrl, 'delete')).toBe('42501');

    await asUser(database, user, (tx) => insertAuditEntry(tx, auditRow(user.tenantId, user.id)));
    expect(await countRows(database.adminUrl, 'audit', 'audit_entry')).toBe(2);
    await expectCheckViolation(() => asUser(database, user, (tx) => updateAuditEntry(tx)));
    await expectCheckViolation(() => asUser(database, user, (tx) => deleteAuditEntry(tx)));
    expect(await countRows(database.adminUrl, 'audit', 'audit_entry')).toBe(2);

    await database.reset();
    expect(await countRows(database.adminUrl, 'audit', 'audit_entry')).toBe(0);
  });
});

describe('counting database', () => {
  it('PERF-T01 TC2 the counting database counts a bare select as one and a transaction with a select as three', async () => {
    const counting = countingDatabase(database.appUrl, 2);
    try {
      await selectOne(counting.db);
      expect(counting.statements()).toBe(1);

      counting.reset();
      await counting.db.transaction((tx) => selectOne(tx));
      expect(counting.statements()).toBe(3);
    } finally {
      await counting.end();
    }
  });

  it('PERF-T01 TC3 the counting database refuses the next query once it has ended', async () => {
    const counting = countingDatabase(database.appUrl, 2);
    await selectOne(counting.db);
    await counting.end();
    await expect(selectOne(counting.db)).rejects.toThrow();
  });
});

function probeLot(index: 0 | 1) {
  const tenant = database.fixture.tenants[index];
  const branchId = tenant?.branches[0]?.id;
  if (!tenant || !branchId) {
    throw new Error('fixture is missing a branch');
  }
  return {
    id: uuidv7(),
    tenantId: tenant.id,
    branchId,
    name: 'probe',
  };
}

function auditRow(tenantId: string, actorId: string): AuditProbeRow {
  return {
    id: uuidv7(),
    tenantId,
    changeSetId: uuidv7(),
    actorId,
    entityId: uuidv7(),
  };
}
