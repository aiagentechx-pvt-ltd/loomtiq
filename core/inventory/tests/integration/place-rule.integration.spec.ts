import { and, eq } from 'drizzle-orm';
import { placeRuleLimits } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import {
  asUser,
  auditEntryProbe,
  defineTenantIsolation,
  expectPostgres,
  useTestDatabase,
  type SeededTenant,
} from '@loomtiq/testing';
import { insertLocation } from '../../infra/location-repository';
import { insertPlaceRule } from '../../infra/place-rule-repository';
import { placeRule } from '../../infra/place-rule-schema';
import { location } from '../../infra/schema';
import { locationPath, savePlaceRuleCommand } from '../../index';
import { tenantBranchId } from './branch-fixture';
import {
  branchId,
  clerk,
  ports,
  runCommand,
  seedLocation,
  useFixtureDatabase,
} from './inventory-fixtures';
import { writeStamp } from './stock-seed';

const database = useTestDatabase();
useFixtureDatabase(database);

const placeZones = () => ({
  zones: [
    { key: 'general', messageKey: 'pack.sample.zone.general', statuses: ['available' as const] },
  ],
});
const withZones = { ...ports, placeZones };

function save(
  body: { locationId: string } & Partial<{
    commandId: string;
    expectedVersion: number | null;
    zoneKey: string | null;
    capacityUnits: number | null;
  }>,
) {
  return runCommand(savePlaceRuleCommand({ branchId: branchId(), ports: withZones }), {
    commandId: uuidv7(),
    expectedVersion: null,
    zoneKey: 'general',
    capacityUnits: 20,
    ...body,
  });
}

function rulesOf(locationId: string) {
  return asUser(database, clerk(), (tx) =>
    tx.select().from(placeRule).where(eq(placeRule.locationId, locationId)),
  );
}

async function insertPlace(tx: AppDatabase, tenant: SeededTenant): Promise<string> {
  const id = uuidv7();
  await insertLocation(tx, {
    id,
    branchId: tenantBranchId(tenant, 0),
    parentId: null,
    locationType: 'storage',
    code: `bin_${id.slice(-8)}`,
    name: 'Bin',
    path: locationPath(null, `bin_${id.slice(-8)}`),
    tenantId: tenant.id,
    actorId: tenant.users.corporate.id,
    at: new Date(),
  });
  return id;
}

async function insertRuleOn(tx: AppDatabase, tenant: SeededTenant, locationId: string) {
  const ruleId = await insertPlaceRule(tx, writeStamp(tenant.users.corporate), {
    branchId: tenantBranchId(tenant, 0),
    locationId,
    zoneKey: 'general',
    capacityUnits: 20,
  });
  if (ruleId === null) {
    throw new Error(`The place rule for ${locationId} was not stored.`);
  }
  return ruleId;
}

defineTenantIsolation({
  name: 'inventory.place_rule',
  schema: 'inventory',
  table: 'place_rule',
  ownership: 'branch',
  insertOwn: async (tx, tenant) => insertRuleOn(tx, tenant, await insertPlace(tx, tenant)),
  readById: async (tx, id) =>
    (await tx.select().from(placeRule).where(eq(placeRule.id, id)))[0] ?? null,
  updateById: async (tx, id) =>
    (
      await tx
        .update(placeRule)
        .set({ capacityUnits: 5 })
        .where(eq(placeRule.id, id))
        .returning({ id: placeRule.id })
    ).length,
  insertForeign: async (tx, _actor, victim) => {
    await insertRuleOn(tx, victim, await insertPlace(tx, victim));
  },
});

describe('place rule', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#928 TC1 stores one rule and one audit row at version 1 for a storage place', async () => {
    const placeId = await seedLocation('storage');
    const commandId = uuidv7();

    const saved = await save({ locationId: placeId, commandId });

    expect(saved.data).toEqual({ commandId, locationId: placeId, version: 1 });
    const rows = await rulesOf(placeId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ zoneKey: 'general', capacityUnits: 20, version: 1 });
    const audits = await asUser(database, clerk(), (tx) =>
      tx
        .select({ fieldName: auditEntryProbe.fieldName })
        .from(auditEntryProbe)
        .where(
          and(
            eq(auditEntryProbe.entity, 'place_rule'),
            eq(auditEntryProbe.entityId, rows[0]?.id ?? ''),
          ),
        ),
    );
    expect(audits.map((row) => row.fieldName)).toEqual(
      expect.arrayContaining(['zone_key', 'capacity_units']),
    );
  });

  it('#928 TC2 refuses a zone key the pack does not list', async () => {
    const placeId = await seedLocation('storage');

    await expect(save({ locationId: placeId, zoneKey: 'cold_room' })).rejects.toMatchObject({
      refusalCode: 'place_zone_unknown',
      fields: [{ field: 'zoneKey', message: expect.stringContaining('cold_room') }],
    });
    expect(await rulesOf(placeId)).toHaveLength(0);
  });

  it('#928 TC3 refuses a virtual place, an inactive place, a place of another branch and an unknown place', async () => {
    const virtualId = await seedLocation('scrap');
    const inactiveId = await seedLocation('storage');
    await asUser(database, clerk(), (tx) =>
      tx.update(location).set({ active: false }).where(eq(location.id, inactiveId)),
    );
    const otherBranchId = await seedLocation('storage', 1);
    const unknownId = uuidv7();

    for (const locationId of [virtualId, inactiveId, otherBranchId, unknownId]) {
      await expect(save({ locationId })).rejects.toMatchObject({
        refusalCode: 'place_rule_not_for_place',
        fields: [{ field: 'locationId', message: expect.stringContaining(locationId) }],
      });
      expect(await rulesOf(locationId)).toHaveLength(0);
    }
  });

  it('#928 TC4 refuses a stale version and keeps the stored rule', async () => {
    const placeId = await seedLocation('storage');
    await save({ locationId: placeId });

    const changed = await save({ locationId: placeId, expectedVersion: 1, capacityUnits: 30 });
    expect(changed.data).toMatchObject({ version: 2 });
    await expect(
      save({ locationId: placeId, expectedVersion: 1, capacityUnits: 40 }),
    ).rejects.toMatchObject({ code: 'WRITE-003', conflict: { version: 2 } });
    await expect(
      save({ locationId: placeId, expectedVersion: null, capacityUnits: 50 }),
    ).rejects.toMatchObject({ code: 'WRITE-003', conflict: { version: 2 } });

    expect(await rulesOf(placeId)).toMatchObject([{ capacityUnits: 30, version: 2 }]);
  });

  it('#928 capacity refuses a value that is not a positive whole number in the table', async () => {
    const placeId = await seedLocation('storage');
    const insertWith = (capacityUnits: number) =>
      asUser(database, clerk(), (tx) =>
        tx.insert(placeRule).values({
          id: uuidv7(),
          tenantId: clerk().tenantId,
          branchId: branchId(),
          createdBy: clerk().id,
          updatedBy: clerk().id,
          locationId: placeId,
          zoneKey: null,
          capacityUnits,
        }),
      );

    await expectPostgres('23514', () => insertWith(0));
    await expectPostgres('23514', () => insertWith(-3));
    await expect(save({ locationId: placeId, capacityUnits: 0 })).rejects.toMatchObject({
      code: 'WRITE-001',
    });
  });

  it('#928 TC6 stores one row when the same command id is sent twice', async () => {
    const placeId = await seedLocation('storage');
    const commandId = uuidv7();

    const first = await save({ locationId: placeId, commandId });
    const replay = await save({ locationId: placeId, commandId });

    expect(replay.data).toEqual(first.data);
    expect(await rulesOf(placeId)).toHaveLength(1);
    await expect(save({ locationId: placeId, commandId, capacityUnits: 99 })).rejects.toMatchObject(
      { code: 'idempotency_conflict' },
    );
  });

  it('#928 limit refuses a new rule once the branch holds the most it may', async () => {
    const placeId = await seedLocation('storage');
    const callerBranch = branchId();
    await asUser(database, clerk(), async (tx) => {
      const ids = Array.from({ length: placeRuleLimits.rulesPerBranchMax }, () => uuidv7());
      await tx.insert(location).values(
        ids.map((id, index) => ({
          id,
          tenantId: clerk().tenantId,
          branchId: callerBranch,
          createdBy: clerk().id,
          updatedBy: clerk().id,
          locationType: 'storage',
          code: `bulk_${index}`,
          name: 'Bulk',
          path: `bulk_${index}`,
        })),
      );
      await tx.insert(placeRule).values(
        ids.map((locationId) => ({
          id: uuidv7(),
          tenantId: clerk().tenantId,
          branchId: callerBranch,
          createdBy: clerk().id,
          updatedBy: clerk().id,
          locationId,
          zoneKey: 'general',
          capacityUnits: 1,
        })),
      );
    });

    await expect(save({ locationId: placeId })).rejects.toMatchObject({
      code: 'WRITE-001',
      fields: [
        {
          field: 'locationId',
          message: expect.stringContaining(String(placeRuleLimits.rulesPerBranchMax)),
        },
      ],
    });
  });
});
