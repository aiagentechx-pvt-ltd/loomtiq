import { eq } from 'drizzle-orm';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  defineTenantIsolation,
  expectPostgres,
  useTestDatabase,
  type SeededTenant,
  type TenantIsolationSubject,
} from '@loomtiq/testing';
import { gatePass } from '../../infra/gate-pass-schema';
import { insertExpectedReceipt, writerAt, type Writer } from './purchasing-fixtures';

const database = useTestDatabase();

const PASS_CODE_A = 'gp-0190a1b2-c3d4-4e5f-8a6b-7c8d9e0f1a2b';
const PASS_CODE_B = 'gp-0190a1b2-c3d4-4e5f-8a6b-7c8d9e0f1a2c';

function homeTenant(): SeededTenant {
  const [tenant] = database.fixture.tenants;
  if (!tenant) {
    throw new Error('the gate pass specs need a seeded tenant');
  }
  return tenant;
}

function inTenant<T>(tenant: SeededTenant, work: (tx: AppDatabase) => Promise<T>): Promise<T> {
  return asUser(database, tenant.users.corporate, work);
}

async function insertPass(
  tx: AppDatabase,
  writer: Writer,
  overrides: Partial<typeof gatePass.$inferInsert> = {},
): Promise<string> {
  const id = uuidv7();
  const actor = writer.tenant.users.corporate.id;
  await tx.insert(gatePass).values({
    tenantId: writer.tenant.id,
    branchId: writer.branchId,
    createdBy: actor,
    updatedBy: actor,
    id,
    expectedReceiptId: await insertExpectedReceipt(tx, writer),
    number: 'GP-00001',
    passCode: PASS_CODE_A,
    vehicleRef: 'VEH-0001',
    driverName: 'Sample Driver',
    issuedByKind: 'buyer',
    issuedById: actor,
    issuedByName: 'Sample Buyer',
    issuedAt: new Date(),
    ...overrides,
  });
  return id;
}

const passSubject: TenantIsolationSubject = {
  name: 'purchasing.gate_pass',
  schema: 'purchasing',
  table: 'gate_pass',
  ownership: 'branch',
  insertOwn: (tx, tenant) => insertPass(tx, writerAt(tenant, 0)),
  readById: async (tx, id) =>
    (await tx.select().from(gatePass).where(eq(gatePass.id, id)))[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(gatePass)
        .set({ updatedBy: homeTenant().users.corporate.id })
        .where(eq(gatePass.id, id))
        .returning({ id: gatePass.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertPass(tx, writerAt(victim, 0));
  },
};

// RCV-T04 TC3: two-tenant isolation.
defineTenantIsolation(passSubject);

describe('gate pass table', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('RCV-T04 TC1 reads a gate pass back for a submitted expected receipt', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const passId = await inTenant(tenant, (tx) => insertPass(tx, writer, { sealRef: 'SEAL-01' }));
    const [row] = await inTenant(tenant, (tx) =>
      tx.select().from(gatePass).where(eq(gatePass.id, passId)),
    );
    expect(row).toMatchObject({
      number: 'GP-00001',
      passCode: PASS_CODE_A,
      vehicleRef: 'VEH-0001',
      driverName: 'Sample Driver',
      sealRef: 'SEAL-01',
      issuedByKind: 'buyer',
      issuedByName: 'Sample Buyer',
    });
  });

  it('RCV-T04 TC2 refuses a second pass for one expected receipt', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    await expectPostgres('23505', () =>
      inTenant(tenant, async (tx) => {
        const expectedReceiptId = await insertExpectedReceipt(tx, writer);
        await insertPass(tx, writer, { expectedReceiptId });
        await insertPass(tx, writer, {
          expectedReceiptId,
          number: 'GP-00002',
          passCode: PASS_CODE_B,
        });
      }),
    );
  });

  it('RCV-T04 TC2 refuses a repeated pass code and a repeated number', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    await inTenant(tenant, (tx) => insertPass(tx, writer));
    await expectPostgres('23505', () =>
      inTenant(tenant, (tx) => insertPass(tx, writer, { passCode: PASS_CODE_B })),
    );
    await expectPostgres('23505', () =>
      inTenant(tenant, (tx) => insertPass(tx, writer, { number: 'GP-00002' })),
    );
    await inTenant(tenant, (tx) =>
      insertPass(tx, writer, { number: 'GP-00002', passCode: PASS_CODE_B }),
    );
  });

  it('RCV-T04 TC2 refuses a pass code in capitals or of the wrong length', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    await expectPostgres('23514', () =>
      inTenant(tenant, (tx) => insertPass(tx, writer, { passCode: PASS_CODE_A.toUpperCase() })),
    );
    await expectPostgres('23514', () =>
      inTenant(tenant, (tx) => insertPass(tx, writer, { passCode: 'gp-0190a1b2' })),
    );
  });

  it('RCV-T04 TC2 refuses empty or over-long vehicle, driver and seal, and an unknown issuer kind', async () => {
    const tenant = homeTenant();
    const writer = writerAt(tenant, 0);
    const add = (overrides: Partial<typeof gatePass.$inferInsert>) =>
      inTenant(tenant, (tx) => insertPass(tx, writer, overrides));
    await expectPostgres('23514', () => add({ vehicleRef: '' }));
    await expectPostgres('23514', () => add({ vehicleRef: 'v'.repeat(31) }));
    await expectPostgres('23514', () => add({ driverName: '' }));
    await expectPostgres('23514', () => add({ driverName: 'd'.repeat(81) }));
    await expectPostgres('23514', () => add({ sealRef: '' }));
    await expectPostgres('23514', () => add({ sealRef: 's'.repeat(101) }));
    await expectPostgres('23514', () => add({ issuedByKind: 'visitor' }));
  });
});
