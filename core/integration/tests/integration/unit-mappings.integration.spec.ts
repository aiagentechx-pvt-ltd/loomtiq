import { asc, eq } from 'drizzle-orm';
import { AuthErrorCode } from '@loomtiq/auth';
import type { SaveUnitMappingsInput } from '@loomtiq/contracts';
import { uuidv7, type AppDatabase } from '@loomtiq/db';
import { asUser, type SeededUser } from '@loomtiq/testing';
import { setConnectionStateCommand } from '../../application/connections';
import { readUnitMappings } from '../../application/read-unit-mappings';
import { IntegrationRefusal } from '../../application/refusal';
import { saveUnitMappingsCommand } from '../../application/unit-mappings';
import { entryDecimalsLimits, type LoomtiqUnit } from '../../index';
import { unitMapping } from '../../infra/schema';
import {
  administrator,
  auditedChanges,
  connectBranch,
  reader,
  refusalOf,
  run,
  storedConnection,
} from './connection-fixture';
import { branchOf, database, home } from './setup-fixture';

const UNITS: readonly LoomtiqUnit[] = [
  { code: 'KGM', decimals: 3 },
  { code: 'MTR', decimals: 2 },
  { code: 'H87', decimals: 0 },
];

/** The unit list, which matches a code whatever its case and answers by the code as asked. */
const ports = {
  loomtiqUnits: (_tx: AppDatabase, asked: readonly string[]) =>
    Promise.resolve(
      new Map(
        asked.flatMap((code) => {
          const unit = UNITS.find((listed) => listed.code === code.toUpperCase());
          return unit ? [[code, unit] as const] : [];
        }),
      ),
    ),
};

const KILOGRAM = { unit: 'KGM', externalUnitCode: 'KG', decimals: 2 };
const METRE = { unit: 'MTR', externalUnitCode: 'M', decimals: 4 };

type NewSet = Pick<SaveUnitMappingsInput, 'connectionId' | 'basedOnVersion' | 'rows'>;

const save = (set: NewSet, as: Parameters<typeof run>[2] = {}) =>
  run(saveUnitMappingsCommand({ ports }), { commandId: uuidv7(), ...set }, as);

const storedMappings = (connectionId: string) =>
  asUser(database, administrator(), (tx) =>
    tx
      .select()
      .from(unitMapping)
      .where(eq(unitMapping.connectionId, connectionId))
      .orderBy(asc(unitMapping.setVersion), asc(unitMapping.unitCode)),
  );

describe('saving unit mappings', () => {
  beforeEach(async () => {
    await database.reset();
  });

  it('#495 TC1 reads the set saved last, and keeps the rows of the one before', async () => {
    const { connectionId } = await connectBranch();
    await save({ connectionId, basedOnVersion: 0, rows: [METRE, KILOGRAM] });
    const firstVersion = await storedMappings(connectionId);

    await save({ connectionId, basedOnVersion: 1, rows: [KILOGRAM] });

    expect(await readUnitMappings(reader(), connectionId)).toEqual({
      connectionId,
      version: 2,
      savedBy: { id: administrator().id, name: administrator().email },
      savedAt: expect.any(String),
      rows: [KILOGRAM],
    });
    expect((await storedMappings(connectionId)).filter((row) => row.setVersion === 1)).toEqual(
      firstVersion,
    );
    expect(firstVersion.map(({ unitCode }) => unitCode)).toEqual(['KGM', 'MTR']);
  });

  it('#495 TC1 raises the version of the connection and audits each mapping', async () => {
    const { connectionId } = await connectBranch();

    const saved = await save({ connectionId, basedOnVersion: 0, rows: [KILOGRAM] });

    expect(saved).toMatchObject({ connectionId, version: 2 });
    expect(await storedConnection(connectionId)).toMatchObject({
      version: 2,
      unitMappingsVersion: 1,
    });
    expect(await auditedChanges(connectionId)).toContainEqual({
      field: 'unit_mappings_version',
      before: 0,
      after: 1,
    });
    const [stored] = await storedMappings(connectionId);
    expect(await auditedChanges(stored?.id ?? '')).toContainEqual({
      field: 'external_unit_code',
      before: null,
      after: 'KG',
    });
  });

  it('#495 TC1 reads version 0 before the first save, and an empty set after it was cleared', async () => {
    const { connectionId } = await connectBranch();
    const nobody = { savedBy: null, savedAt: null, rows: [] };

    expect(await readUnitMappings(reader(), connectionId)).toMatchObject({ version: 0, ...nobody });

    await save({ connectionId, basedOnVersion: 0, rows: [] });

    expect(await readUnitMappings(reader(), connectionId)).toMatchObject({ version: 1, ...nobody });
  });

  it('#495 TC2 refuses a set that was opened before another one was saved', async () => {
    const { connectionId } = await connectBranch();
    await save({ connectionId, basedOnVersion: 0, rows: [KILOGRAM] });

    expect(await refusalOf(save({ connectionId, basedOnVersion: 0, rows: [METRE] }))).toMatchObject(
      { code: 'unit_mappings_changed' },
    );
  });

  it('#495 TC2 lets one of two saves at the same time win', async () => {
    const { connectionId } = await connectBranch();

    const saves = await Promise.allSettled([
      save({ connectionId, basedOnVersion: 0, rows: [KILOGRAM] }),
      save({ connectionId, basedOnVersion: 0, rows: [METRE] }),
    ]);

    const [refused] = saves.filter((saved) => saved.status === 'rejected');
    expect(refused?.reason).toBeInstanceOf(IntegrationRefusal);
    expect(refused?.reason.toBody()).toMatchObject({ code: 'unit_mappings_changed' });
    expect(await storedMappings(connectionId)).toHaveLength(1);
  });

  it('#495 TC3 refuses a unit that is not in the list, and names it', async () => {
    const { connectionId } = await connectBranch();
    const unknown = { unit: 'ZZZ', externalUnitCode: 'Z', decimals: 0 };

    const refusal = await refusalOf(
      save({ connectionId, basedOnVersion: 0, rows: [KILOGRAM, unknown] }),
    );

    expect(refusal).toMatchObject({
      code: 'unit_unknown',
      fields: [{ field: 'rows.1.unit', message: expect.stringContaining('ZZZ') }],
    });
  });

  it('#495 TC3 refuses one unit in two spellings', async () => {
    const { connectionId } = await connectBranch();
    const rows = [KILOGRAM, { ...KILOGRAM, unit: 'kgm' }];

    expect(await refusalOf(save({ connectionId, basedOnVersion: 0, rows }))).toMatchObject({
      code: 'WRITE-001',
      fields: [{ field: 'rows.1.unit' }],
    });
  });

  it('#495 TC3 stores a unit as the list writes it', async () => {
    const { connectionId } = await connectBranch();

    await save({ connectionId, basedOnVersion: 0, rows: [{ ...KILOGRAM, unit: 'kgm' }] });

    expect((await storedMappings(connectionId)).map(({ unitCode }) => unitCode)).toEqual(['KGM']);
  });

  it('#495 TC5 answers a repeated command with its result', async () => {
    const { connectionId } = await connectBranch();
    const body = { commandId: uuidv7(), connectionId, basedOnVersion: 0, rows: [KILOGRAM] };
    const command = saveUnitMappingsCommand({ ports });
    const first = await run(command, body);

    expect(await run(command, body)).toEqual(first);
    expect(await refusalOf(run(command, { ...body, rows: [] }))).toMatchObject({
      code: 'idempotency_conflict',
    });
  });

  it('#495 TC5 finds no connection outside the scope, to save or to read', async () => {
    const { connectionId } = await connectBranch({}, branchOf(home(), 1));
    const [branchUser] = home().users.branch;
    const notFound = { code: 'connection_not_found' };

    expect(
      await refusalOf(
        save({ connectionId, basedOnVersion: 0, rows: [KILOGRAM] }, { user: branchUser }),
      ),
    ).toMatchObject(notFound);
    expect(await refusalOf(readUnitMappings(reader(branchUser), connectionId))).toMatchObject(
      notFound,
    );
  });

  it('#495 TC5 refuses a person who may only see the mappings', async () => {
    const { connectionId } = await connectBranch();

    await expect(
      save(
        { connectionId, basedOnVersion: 0, rows: [KILOGRAM] },
        { granted: ['integration.mapping.view'] },
      ),
    ).rejects.toMatchObject({ code: AuthErrorCode.missingPermission });
  });
});

describe('the decimals a quantity may have where it is entered', () => {
  beforeEach(async () => {
    await database.reset();
  });

  const limitsIn = async (
    branchId: string,
    unitCodes: readonly string[],
    user: SeededUser = administrator(),
  ) => {
    const scope = await database.resolver.resolve({
      tenantId: user.tenantId,
      userId: user.id,
      assignment: user.assignment,
    });
    return asUser(database, user, (tx) =>
      entryDecimalsLimits(ports, tx, { scope, branchId, unitCodes }),
    );
  };

  it('#495 TC4 are refused for a branch outside the scope, whose connection is hidden', async () => {
    const branchId = branchOf(home(), 1);
    await connectBranch({}, branchId);

    await expect(limitsIn(branchId, ['KGM'], home().users.branch[0])).rejects.toMatchObject({
      code: AuthErrorCode.outsideScope,
    });
  });

  it('#495 TC4 have no limit in a branch without a connection', async () => {
    await connectBranch({}, branchOf(home(), 1));

    expect(await limitsIn(branchOf(home()), ['KGM'])).toEqual(
      new Map([['KGM', { kind: 'not_connected' }]]),
    );
  });

  it('#495 TC4 are the smaller of ours and the external system, for each asked unit', async () => {
    const { connectionId } = await connectBranch();
    await save({ connectionId, basedOnVersion: 0, rows: [KILOGRAM, METRE] });

    expect(await limitsIn(branchOf(home()), ['KGM', 'kgm', 'MTR', 'H87', 'ZZZ'])).toEqual(
      new Map([
        ['KGM', { kind: 'limit', decimals: 2 }],
        ['kgm', { kind: 'limit', decimals: 2 }],
        ['MTR', { kind: 'limit', decimals: 2 }],
        ['H87', { kind: 'unit_not_mapped' }],
        ['ZZZ', { kind: 'unit_not_mapped' }],
      ]),
    );
  });

  it('#495 TC4 follow the set in force, and hold while the connection is paused', async () => {
    const { connectionId } = await connectBranch();
    await save({ connectionId, basedOnVersion: 0, rows: [KILOGRAM] });
    const { version } = await save({ connectionId, basedOnVersion: 1, rows: [METRE] });
    await run(setConnectionStateCommand(), {
      commandId: uuidv7(),
      connectionId,
      version,
      state: 'paused',
    });

    expect(await limitsIn(branchOf(home()), ['KGM', 'MTR'])).toEqual(
      new Map([
        ['KGM', { kind: 'unit_not_mapped' }],
        ['MTR', { kind: 'limit', decimals: 2 }],
      ]),
    );
  });
});
