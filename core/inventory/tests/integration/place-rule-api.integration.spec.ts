import { eq } from 'drizzle-orm';
import { AuthErrorCode } from '@loomtiq/auth';
import {
  placeRuleErrors,
  placeRuleLimits,
  putAwaySuggestionSchema,
  type SavePlaceRuleCommand,
} from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, useTestDatabase } from '@loomtiq/testing';
import { WriteError } from '@loomtiq/write';
import { httpWriteFailure } from '../../api/write-error.filter';
import { readPlaceRules } from '../../application/read-place-rules';
import { placeRule } from '../../infra/place-rule-schema';
import { homeTenant, tenantBranchUser } from './branch-fixture';
import {
  branchId,
  clerk,
  ports,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import {
  inventoryHttpController,
  inventoryHttpRequestWithPermissions,
} from './inventory-http-fixture';
import { stockReaderOf, stockReadPorts } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const zones = [
  { key: 'general', messageKey: 'pack.sample.zone.general', statuses: ['available' as const] },
];
const httpPorts = { ...ports, ...stockReadPorts(), placeZones: () => ({ zones }) };
const routes = () => inventoryHttpController(database, { ports: httpPorts });

const PLACE_RULE_KEYS = ['inventory.place-rule.save', 'inventory.place-rule.view'] as const;
const NOT_A_UUID_PREFIX = '0199b2a0-7c31-7abc-8def-';

function requestWith(keys: readonly string[], onBranch: 0 | 1 = 0) {
  return inventoryHttpRequestWithPermissions(branchId(onBranch), new Set(keys));
}

function ruleBody(locationId: string, change: Partial<SavePlaceRuleCommand> = {}) {
  return {
    commandId: uuidv7(),
    locationId,
    expectedVersion: null,
    zoneKey: 'general',
    capacityUnits: 4,
    ...change,
  };
}

async function rulesStored() {
  return asUser(database, clerk(), (tx) => tx.select().from(placeRule));
}

async function auditsOfRule(ruleId: string) {
  return asUser(database, clerk(), (tx) =>
    tx
      .select({ fieldName: auditEntryProbe.fieldName })
      .from(auditEntryProbe)
      .where(eq(auditEntryProbe.entityId, ruleId)),
  );
}

describe('place rule and suggestion routes', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#931 TC1 saves a rule for a caller holding inventory.place-rule.save, with its audit rows', async () => {
    const placeId = await seedLocation('storage');

    const saved = await routes().savePlaceRule(
      requestWith(['inventory.place-rule.save']),
      ruleBody(placeId),
    );

    expect(saved.data).toMatchObject({ locationId: placeId, version: 1 });
    const [stored] = await rulesStored();
    expect(stored).toMatchObject({ locationId: placeId, zoneKey: 'general', capacityUnits: 4 });
    expect((await auditsOfRule(stored?.id ?? '')).map((row) => row.fieldName)).toEqual(
      expect.arrayContaining(['zone_key', 'capacity_units']),
    );
  });

  it('#931 TC1 refuses a caller without inventory.place-rule.save with 403 and stores nothing', async () => {
    const placeId = await seedLocation('storage');

    const refused = await routes()
      .savePlaceRule(
        requestWith(['inventory.place-rule.view', 'inventory.location.save']),
        ruleBody(placeId),
      )
      .catch((error: unknown) => error);

    expect(refused).toMatchObject({ code: AuthErrorCode.missingPermission, status: 403 });
    expect(await rulesStored()).toEqual([]);
  });

  it('#931 TC1 a zone the pack does not list is 422 with the code, and a stale version is 409', async () => {
    const placeId = await seedLocation('storage');
    const request = requestWith(PLACE_RULE_KEYS);

    const unknownZone = await routes()
      .savePlaceRule(request, ruleBody(placeId, { zoneKey: 'cold_room' }))
      .catch((error: unknown) => error);
    if (!(unknownZone instanceof WriteError)) {
      throw new Error('a zone the pack does not list should be refused');
    }
    expect(httpWriteFailure(unknownZone)).toMatchObject({
      status: 422,
      body: { code: placeRuleErrors.zoneUnknown.code },
    });

    await routes().savePlaceRule(request, ruleBody(placeId));
    const stale = await routes()
      .savePlaceRule(request, ruleBody(placeId, { expectedVersion: 7 }))
      .catch((error: unknown) => error);
    expect(stale).toMatchObject({ status: 409 });
  });

  it('#931 TC2 the rules of the caller branches show with place, zone, capacity and version', async () => {
    const homePlace = await seedLocation('storage');
    const otherBranchPlace = await seedLocation('storage', 1);
    await routes().savePlaceRule(requestWith(PLACE_RULE_KEYS), ruleBody(homePlace));
    await routes().savePlaceRule(
      requestWith(PLACE_RULE_KEYS, 1),
      ruleBody(otherBranchPlace, { zoneKey: null, capacityUnits: 9 }),
    );

    const corporate = await routes().placeRules(requestWith(PLACE_RULE_KEYS));
    const branchOnly = await readPlaceRules(
      stockReaderOf(database, tenantBranchUser(homeTenant(database), 0)),
    );

    expect(corporate.data.rows.map((row) => row.locationId).sort()).toEqual(
      [homePlace, otherBranchPlace].sort(),
    );
    expect(corporate.data.rows.find((row) => row.locationId === otherBranchPlace)).toMatchObject({
      zoneKey: null,
      capacityUnits: 9,
      version: 1,
    });
    expect(branchOnly.rows).toEqual([
      expect.objectContaining({
        locationId: homePlace,
        zoneKey: 'general',
        capacityUnits: 4,
        version: 1,
      }),
    ]);
  });

  it('#931 TC3 a suggestion read of 51 handling units is 400, and one of 50 is answered', async () => {
    const unitIds = (total: number) =>
      Array.from(
        { length: total },
        (_, index) => `${NOT_A_UUID_PREFIX}${String(index).padStart(12, '0')}`,
      );
    const request = requestWith(['inventory.stock.view']);

    const refused = await routes()
      .putAwaySuggestions(request, {
        handlingUnitIds: unitIds(placeRuleLimits.suggestionUnitsMax + 1).join(','),
      })
      .catch((error: unknown) => error);
    const answered = await routes().putAwaySuggestions(request, {
      handlingUnitIds: unitIds(placeRuleLimits.suggestionUnitsMax).join(','),
    });

    expect(refused).toMatchObject({ status: 400, code: 'WRITE-001' });
    expect(answered.data.map((suggestion) => putAwaySuggestionSchema.parse(suggestion))).toEqual(
      [],
    );
  });
});
