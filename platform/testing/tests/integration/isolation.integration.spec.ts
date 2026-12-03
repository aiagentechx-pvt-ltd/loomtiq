import { uuidv7 } from '@loomtiq/db';
import {
  defineAppendOnlyTenantIsolation,
  defineTenantIsolation,
  exerciseAppendOnlyTenantIsolation,
  exerciseTenantIsolation,
  TenantIsolationError,
  useTestDatabase,
  type AppendOnlyTenantIsolationSubject,
  type TenantIsolationSubject,
} from '../../src';
import {
  attemptUpdateLedger,
  insertLot,
  insertMaterial,
  insertLedger,
  insertWarehouse,
  installProbeTables,
  readLot,
  readLotAdmin,
  readMaterial,
  readLedger,
  readWarehouse,
  updateLot,
  updateMaterial,
  updateWarehouse,
} from '../probes.sql-escape';

const database = useTestDatabase();

beforeAll(async () => {
  await installProbeTables(database.adminUrl);
});

defineTenantIsolation(lotSubject());
defineTenantIsolation(warehouseSubject());
defineTenantIsolation(materialSubject());
defineAppendOnlyTenantIsolation(ledgerSubject());

describe('leaking read', () => {
  it('fails when the read uses the admin connection', async () => {
    await database.reset();
    const subject: TenantIsolationSubject = {
      ...lotSubject(),
      readById(_tx, id) {
        return readLotAdmin(database.adminUrl, id);
      },
    };
    try {
      await exerciseTenantIsolation(database, subject);
      expect.fail('the admin read should fail the invisibility check');
    } catch (error) {
      if (!(error instanceof TenantIsolationError)) {
        throw error;
      }
      expect(error.message).toContain('expected the row to be invisible');
    }
  });
});

describe('append-only suite on an updatable table', () => {
  it('fails when the table allows updates #TST-T02 TC2', async () => {
    await database.reset();
    const lot = lotSubject();
    const subject: AppendOnlyTenantIsolationSubject = {
      name: lot.name,
      schema: lot.schema,
      table: lot.table,
      ownership: lot.ownership,
      insertOwn: lot.insertOwn,
      readById: lot.readById,
      attemptUpdateById: lot.updateById,
      insertForeign: lot.insertForeign,
    };
    try {
      await exerciseAppendOnlyTenantIsolation(database, subject);
      expect.fail('an updatable table should fail the append-only suite');
    } catch (error) {
      if (!(error instanceof TenantIsolationError)) {
        throw error;
      }
      expect(error.message).toContain(subject.name);
    }
  });
});

function lotSubject(): TenantIsolationSubject {
  return {
    name: 'testing_probe.lot',
    schema: 'testing_probe',
    table: 'lot',
    ownership: 'branch',
    async insertOwn(tx, tenant) {
      const id = uuidv7();
      const branchId = tenant.branches[0]?.id;
      if (!branchId) {
        throw new Error('tenant has no branch');
      }
      await insertLot(tx, { id, tenantId: tenant.id, branchId, name: tenant.code });
      return id;
    },
    readById: (tx, id) => readLot(tx, id),
    updateById: (tx, id) => updateLot(tx, id),
    async insertForeign(tx, _actor, victim) {
      const branchId = victim.branches[0]?.id;
      if (!branchId) {
        throw new Error('victim has no branch');
      }
      await insertLot(tx, {
        id: uuidv7(),
        tenantId: victim.id,
        branchId,
        name: 'foreign',
      });
    },
  };
}

function warehouseSubject(): TenantIsolationSubject {
  return {
    name: 'testing_probe.warehouse',
    schema: 'testing_probe',
    table: 'warehouse',
    ownership: 'company',
    async insertOwn(tx, tenant) {
      const id = uuidv7();
      const companyId = tenant.companies[0]?.id;
      if (!companyId) {
        throw new Error('tenant has no company');
      }
      await insertWarehouse(tx, { id, tenantId: tenant.id, companyId, name: tenant.code });
      return id;
    },
    readById: (tx, id) => readWarehouse(tx, id),
    updateById: (tx, id) => updateWarehouse(tx, id),
    async insertForeign(tx, _actor, victim) {
      const companyId = victim.companies[0]?.id;
      if (!companyId) {
        throw new Error('victim has no company');
      }
      await insertWarehouse(tx, {
        id: uuidv7(),
        tenantId: victim.id,
        companyId,
        name: 'foreign',
      });
    },
  };
}

function materialSubject(): TenantIsolationSubject {
  return {
    name: 'testing_probe.material',
    schema: 'testing_probe',
    table: 'material',
    ownership: 'tenant',
    async insertOwn(tx, tenant) {
      const id = uuidv7();
      await insertMaterial(tx, { id, tenantId: tenant.id, name: tenant.code });
      return id;
    },
    readById: (tx, id) => readMaterial(tx, id),
    updateById: (tx, id) => updateMaterial(tx, id),
    async insertForeign(tx, _actor, victim) {
      await insertMaterial(tx, { id: uuidv7(), tenantId: victim.id, name: 'foreign' });
    },
  };
}

function ledgerSubject(): AppendOnlyTenantIsolationSubject {
  return {
    name: 'testing_probe.ledger',
    schema: 'testing_probe',
    table: 'ledger',
    ownership: 'tenant',
    async insertOwn(tx, tenant) {
      const id = uuidv7();
      await insertLedger(tx, { id, tenantId: tenant.id, name: tenant.code });
      return id;
    },
    readById: (tx, id) => readLedger(tx, id),
    attemptUpdateById: (tx, id) => attemptUpdateLedger(tx, id),
    async insertForeign(tx, _actor, victim) {
      await insertLedger(tx, { id: uuidv7(), tenantId: victim.id, name: 'foreign' });
    },
  };
}
