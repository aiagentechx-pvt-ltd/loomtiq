import { putAwaySuggestionSchema } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, useTestDatabase } from '@loomtiq/testing';
import { WriteError } from '@loomtiq/write';
import { readPutAwaySuggestions } from '../../application/read-put-away-suggestions';
import { savePlaceRuleCommand, setInspectionRequiredCommand } from '../../index';
import { insertLocation } from '../../infra/location-repository';
import { homeTenant, tenantBranchId, tenantBranchUser } from './branch-fixture';
import { nar, receiveAt, unitItem, unitReads, unitPorts } from './handling-unit-fixtures';
import {
  branchId,
  clerk,
  qty,
  receiveStockAt,
  runCommand,
  seedItem,
  seedLocation,
  unitCodeOf,
  useFixtureDatabase,
} from './inventory-fixtures';
import { insertStockCount } from './stock-count-fixture';
import { countingReaderOf, stockReaderOf } from './stock-read-fixture';

const database = useTestDatabase();
useFixtureDatabase(database);

const MANY_UNITS = 50;

const zones = [
  { key: 'general', messageKey: 'pack.sample.zone.general', statuses: ['available' as const] },
  {
    key: 'quarantine',
    messageKey: 'pack.sample.zone.quarantine',
    statuses: ['quality_hold' as const],
  },
];
const readPorts = { placeZones: () => ({ zones }) };
const rulePorts = { ...unitPorts, placeZones: readPorts.placeZones };

function readerOf(user = clerk()) {
  return stockReaderOf(database, user);
}

async function seedBin(code: string, branchIndex: 0 | 1 = 0): Promise<string> {
  const id = uuidv7();
  const user = clerk();
  await asUser(database, user, (tx) =>
    insertLocation(tx, {
      id,
      branchId: tenantBranchId(homeTenant(database), branchIndex),
      parentId: null,
      locationType: 'storage',
      code,
      name: code,
      path: code,
      tenantId: user.tenantId,
      actorId: user.id,
      at: new Date(),
    }),
  );
  return id;
}

async function ruleOn(
  locationId: string,
  rule: { zoneKey: string | null; capacityUnits: number | null },
) {
  await runCommand(savePlaceRuleCommand({ branchId: branchId(), ports: rulePorts }), {
    commandId: uuidv7(),
    locationId,
    expectedVersion: null,
    ...rule,
  });
}

/** An item kept in boxes; an inspected one is received on hold. */
async function boxedItem(inspectionRequired: boolean): Promise<string> {
  const itemId = await unitItem();
  if (inspectionRequired) {
    await runCommand(setInspectionRequiredCommand, {
      commandId: uuidv7(),
      itemId,
      inspectionRequired,
    });
  }
  return itemId;
}

function boxLine(itemId: string, toLocationId: string, code: string) {
  return {
    itemId,
    variantId: null,
    quantity: nar('10'),
    toLocationId,
    handlingUnit: { code, typeKey: 'type_box', parent: null },
  };
}

async function unitIdOf(code: string): Promise<string> {
  return (await unitReads(database).storedUnit(code)).id;
}

/** Receives one box at a new receiving dock and returns the unit's id. */
async function receiveBox(code: string, inspectionRequired: boolean, branchIndex: 0 | 1 = 0) {
  const dock = await seedLocation('receiving', branchIndex);
  await receiveAt(branchIndex, [boxLine(await boxedItem(inspectionRequired), dock, code)]);
  return unitIdOf(code);
}

function suggest(
  query: { handlingUnitIds: string[]; without?: string[] },
  user = clerk(),
  ports: Parameters<typeof readPutAwaySuggestions>[1] = readPorts,
) {
  return readPutAwaySuggestions(readerOf(user), ports, query);
}

async function fillWithLooseLine(placeId: string): Promise<void> {
  await receiveStockAt(await seedItem({ unit: 'NAR' }), placeId, qty('1', 'NAR'));
}

describe('put-away suggestion read', () => {
  beforeEach(async () => {
    await database.reset();
    unitCodeOf.clear();
  });

  it('#930 TC1 a held unit is suggested the quarantine bin, not the general bin ahead of it', async () => {
    const general = await seedBin('A-GENERAL');
    const quarantine = await seedBin('B-QUARANTINE');
    await ruleOn(general, { zoneKey: 'general', capacityUnits: 5 });
    await ruleOn(quarantine, { zoneKey: 'quarantine', capacityUnits: 5 });
    const unitId = await receiveBox('B1', true);

    const [suggestion] = await suggest({ handlingUnitIds: [unitId] });

    expect(putAwaySuggestionSchema.parse(suggestion)).toEqual(suggestion);
    expect(suggestion).toMatchObject({
      handlingUnitId: unitId,
      noPlace: null,
      place: { id: quarantine, used: 0, reasonKeys: ['zone_matches_status', 'has_room'] },
    });
  });

  it('#930 TC2 a bin at capacity is skipped and the next bin is suggested', async () => {
    const full = await seedBin('A-FULL');
    const next = await seedBin('B-NEXT');
    await ruleOn(full, { zoneKey: 'general', capacityUnits: 1 });
    await ruleOn(next, { zoneKey: 'general', capacityUnits: 1 });
    await fillWithLooseLine(full);
    const unitId = await receiveBox('B1', false);

    const [suggestion] = await suggest({ handlingUnitIds: [unitId] });

    expect(suggestion?.place).toMatchObject({ id: next, used: 0 });
  });

  it('#930 TC2 every bin full gives no place and says why', async () => {
    const full = await seedBin('A-FULL');
    await ruleOn(full, { zoneKey: 'general', capacityUnits: 1 });
    await fillWithLooseLine(full);
    const unitId = await receiveBox('B1', false);

    const [suggestion] = await suggest({ handlingUnitIds: [unitId] });

    expect(suggestion).toEqual({
      handlingUnitId: unitId,
      place: null,
      noPlace: 'every_place_full',
    });
  });

  it('#930 TC2 a unit stored in the bin counts one against its capacity', async () => {
    const holding = await seedBin('A-HOLDING');
    const next = await seedBin('B-NEXT');
    await ruleOn(holding, { zoneKey: 'general', capacityUnits: 1 });
    await receiveAt(0, [boxLine(await boxedItem(false), holding, 'STORED')]);
    const unitId = await receiveBox('B1', false);

    const [suggestion] = await suggest({ handlingUnitIds: [unitId] });

    expect(suggestion?.place?.id).toBe(next);
  });

  it('#930 TC3 a bin frozen by a stock count is skipped, empty or not', async () => {
    const frozen = await seedBin('A-FROZEN');
    const open = await seedBin('B-OPEN');
    await insertStockCount(database, { locationIds: [frozen] });
    const unitId = await receiveBox('B1', false);

    const [suggestion] = await suggest({ handlingUnitIds: [unitId] });

    expect(suggestion?.place?.id).toBe(open);
  });

  it('#930 TC4 naming the first suggestion in without returns the next bin', async () => {
    const first = await seedBin('A-FIRST');
    const second = await seedBin('B-SECOND');
    const unitId = await receiveBox('B1', false);

    const [initial] = await suggest({ handlingUnitIds: [unitId] });
    const [again] = await suggest({ handlingUnitIds: [unitId], without: [first] });

    expect(initial?.place?.id).toBe(first);
    expect(again?.place?.id).toBe(second);
  });

  it('#930 TC5 a unit of a branch the caller cannot see gets no suggestion', async () => {
    await seedBin('A-HOME');
    await seedBin('A-ELSEWHERE', 1);
    const elsewhere = await receiveBox('B1', false, 1);
    const branchUser = tenantBranchUser(homeTenant(database), 0);
    const otherTenant = database.fixture.tenants[1];
    if (otherTenant === undefined) {
      throw new Error('the fixture needs a second tenant');
    }

    expect(await suggest({ handlingUnitIds: [elsewhere] }, branchUser)).toEqual([]);
    expect(await suggest({ handlingUnitIds: [elsewhere] }, otherTenant.users.corporate)).toEqual(
      [],
    );
  });

  it('#930 TC5 a unit is suggested only bins of its own branch', async () => {
    await seedBin('A-HOME');
    const elsewhereBin = await seedBin('B-ELSEWHERE', 1);
    const elsewhere = await receiveBox('B1', false, 1);

    const [suggestion] = await suggest({ handlingUnitIds: [elsewhere] });

    expect(suggestion?.place?.id).toBe(elsewhereBin);
  });

  it('#930 TC6 the statement count for 50 units equals that for 1 unit', async () => {
    const dock = await seedLocation('receiving');
    const itemId = await boxedItem(false);
    await seedBin('A-BIN');
    await seedBin('B-BIN');
    await receiveAt(
      0,
      Array.from({ length: MANY_UNITS }, (_, index) => boxLine(itemId, dock, `B${index}`)),
    );
    const unitIds = await Promise.all(
      Array.from({ length: MANY_UNITS }, (_, index) => unitIdOf(`B${index}`)),
    );
    const counting = countingReaderOf(database, clerk());
    try {
      const statementsOf = async (handlingUnitIds: string[]) => {
        const before = counting.statements();
        await readPutAwaySuggestions(counting.reader, readPorts, { handlingUnitIds });
        return counting.statements() - before;
      };
      await statementsOf(unitIds);
      const one = await statementsOf(unitIds.slice(0, 1));
      const many = await statementsOf(unitIds);
      expect(many).toBe(one);
    } finally {
      await counting.end();
    }
  });

  it('#930 TC7 a bin with no capacity, or no rule, has no limit', async () => {
    const unlimited = await seedBin('A-UNLIMITED');
    const bare = await seedBin('B-BARE');
    await ruleOn(unlimited, { zoneKey: 'general', capacityUnits: null });
    const first = await receiveBox('B1', false);
    const second = await receiveBox('B2', false);
    await fillWithLooseLine(unlimited);

    const suggestions = await suggest({ handlingUnitIds: [first, second] });

    expect(suggestions[0]?.place).toMatchObject({
      id: unlimited,
      capacityUnits: null,
      reasonKeys: ['zone_matches_status', 'no_limit'],
    });
    expect(suggestions[1]?.place).toMatchObject({ id: unlimited });
    const [onlyBare] = await suggest({ handlingUnitIds: [first], without: [unlimited] });
    expect(onlyBare?.place).toMatchObject({ id: bare, zoneKey: null, reasonKeys: ['no_limit'] });
  });

  it('#930 TC1 without the pack zones, zones are ignored and no zone reason is given', async () => {
    const bin = await seedBin('A-BIN');
    await ruleOn(bin, { zoneKey: 'quarantine', capacityUnits: 5 });
    const unitId = await receiveBox('B1', false);

    const [suggestion] = await suggest({ handlingUnitIds: [unitId] }, clerk(), {});

    expect(suggestion?.place).toMatchObject({ id: bin, zoneKey: null, reasonKeys: ['has_room'] });
  });

  it('#930 TC1 a query that is not a list of unit ids is refused as WRITE-001', async () => {
    await expect(suggest({ handlingUnitIds: [] })).rejects.toBeInstanceOf(WriteError);
  });
});
