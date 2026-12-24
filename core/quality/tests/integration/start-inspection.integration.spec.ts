import { and, asc, eq } from 'drizzle-orm';
import { inspectionErrors } from '@loomtiq/contracts';
import { uuidv7 } from '@loomtiq/db';
import { asUser, auditEntryProbe, type SeededUser } from '@loomtiq/testing';
import { executeCommand } from '@loomtiq/write';
import {
  canonicalParams,
  createScoringRegistry,
  readInspectionSetup,
  type QualityPorts,
  type SettableLimits,
} from '../../index';
import { startInspectionCommand } from '../../application/start-inspection';
import { inspection, inspectionRequest, inspectionUnit } from '../../infra/schema';
import {
  branchOf,
  callerOf,
  create,
  createSeries,
  createUnitRequest,
  database,
  home,
  requestBody,
  unitKeys,
} from './request-fixtures';
import {
  catalogue,
  METHOD_VERSION,
  REGISTERED_METHOD_KEY,
  standardA,
  standardWithoutMethod,
  STANDARD_PARAMETERS,
  STARTER_GRANTED,
  startPorts,
} from './start-inspection-fixtures';

describe('start an inspection on a ready request', () => {
  const clerk = () => home().users.corporate;
  let lineNumber = 0;

  beforeEach(async () => {
    await database.reset();
    await createSeries(clerk(), branchOf(home(), 0).companyId);
  });

  function startBody(requestId: string, overrides: Record<string, unknown> = {}) {
    return {
      commandId: uuidv7(),
      businessDate: '2026-12-22',
      requestId,
      expectedRequestVersion: 1,
      standardCode: standardA.code,
      ...overrides,
    };
  }

  async function start(
    body: unknown,
    options: {
      granted?: ReadonlySet<string>;
      user?: SeededUser;
      ports?: Parameters<typeof startInspectionCommand>[0]['ports'];
    } = {},
  ) {
    const command = startInspectionCommand({
      branchId: branchOf(home(), 0).id,
      ports: options.ports ?? startPorts,
    });
    return executeCommand(
      await callerOf(options.user ?? clerk(), options.granted ?? STARTER_GRANTED),
      command,
      body,
    );
  }

  async function singleKeyRequest(overrides: Parameters<typeof requestBody>[0] = {}) {
    lineNumber += 1;
    const sourceDocument = {
      module: 'purchasing',
      type: 'goods_receipt',
      id: 'GR-2',
      lineId: `LINE-${lineNumber}`,
    };
    const { data: created } = await create(
      clerk(),
      requestBody({ stockKeyId: uuidv7(), sourceDocument, ...overrides }),
    );
    return created.requestId;
  }

  async function storedRequest(requestId: string) {
    const rows = await asUser(database, clerk(), (tx) =>
      tx.select().from(inspectionRequest).where(eq(inspectionRequest.id, requestId)).limit(1),
    );
    return rows[0];
  }

  /** Puts the request in a state by hand, as another command would have left it. */
  async function setState(requestId: string, state: string) {
    await asUser(database, clerk(), async (tx) => {
      await tx
        .update(inspectionRequest)
        .set({ state })
        .where(eq(inspectionRequest.id, requestId))
        .returning({ id: inspectionRequest.id });
    });
  }

  async function storedInspections(requestId: string) {
    return asUser(database, clerk(), (tx) =>
      tx.select().from(inspection).where(eq(inspection.requestId, requestId)),
    );
  }

  async function storedUnits(requestId: string) {
    return asUser(database, clerk(), (tx) =>
      tx
        .select()
        .from(inspectionUnit)
        .where(eq(inspectionUnit.requestId, requestId))
        .orderBy(asc(inspectionUnit.position)),
    );
  }

  async function auditedFields(entity: string, entityId: string) {
    const rows = await asUser(database, clerk(), (tx) =>
      tx
        .select()
        .from(auditEntryProbe)
        .where(and(eq(auditEntryProbe.entity, entity), eq(auditEntryProbe.entityId, entityId)))
        // Entry ids are time-ordered: the newest entry for a field wins below.
        .orderBy(asc(auditEntryProbe.id)),
    );
    return Object.fromEntries(
      rows.map((row) => [row.fieldName, { before: row.beforeValue, after: row.afterValue }]),
    );
  }

  it('FPI-09 TC1 starts the inspection with one open unit per stock key, ordered by label', async () => {
    const { requestId, stockKeys } = await createUnitRequest(clerk());
    const { data: started } = await start(startBody(requestId));
    expect(started).toMatchObject({ requestId, version: 2, state: 'in_progress' });
    const [stored] = await storedInspections(requestId);
    expect(stored).toMatchObject({
      id: started.inspectionId,
      standardCode: standardA.code,
      standardVersion: standardA.version,
      packVersion: standardA.packVersion,
      minimumUnits: standardA.minimumUnits,
      methodKey: REGISTERED_METHOD_KEY,
      methodVersion: METHOD_VERSION,
      paramsSnapshot: canonicalParams(STANDARD_PARAMETERS),
      state: 'open',
    });
    const units = await storedUnits(requestId);
    const labels = stockKeys.map((key) => key.handlingUnitCode).sort();
    expect(units.map((unit) => unit.label)).toEqual(labels);
    expect(units.map((unit) => unit.position)).toEqual([1, 2, 3]);
    expect(units.every((unit) => unit.state === 'open')).toBe(true);
    const labelled = stockKeys.find((key) => key.handlingUnitCode === labels[0]);
    expect(units[0]).toMatchObject({
      stockKeyId: labelled?.stockKeyId,
      quantityValue: '50.000000',
      quantityUnit: 'MTR',
    });
    expect(await storedRequest(requestId)).toMatchObject({ state: 'in_progress', version: 2 });
    expect(await auditedFields('inspection', started.inspectionId)).toMatchObject({
      standard_code: { after: standardA.code },
      unit_count: { after: '3' },
    });
    expect(await auditedFields('inspection_request', requestId)).toMatchObject({
      state: { before: 'ready', after: 'in_progress' },
    });
  });

  it('FPI-09 TC2 makes one unit named by the lot code for a request with a single stock key', async () => {
    const requestId = await singleKeyRequest();
    const before = await storedRequest(requestId);
    await start(startBody(requestId));
    const units = await storedUnits(requestId);
    expect(units).toHaveLength(1);
    expect(units[0]).toMatchObject({
      label: 'LOT-1',
      stockKeyId: before?.stockKeyId,
      quantityValue: '120.500000',
      quantityUnit: 'MTR',
      state: 'open',
    });
  });

  it('FPI-09 TC3 refuses a request with no stock and stores nothing', async () => {
    const requestId = await singleKeyRequest({ stockKeyId: null });
    const before = await storedRequest(requestId);
    await expect(start(startBody(requestId))).rejects.toMatchObject({
      fields: [{ field: 'requestId', message: inspectionErrors.noUnits.message }],
    });
    expect(await storedRequest(requestId)).toEqual(before);
    expect(await storedInspections(requestId)).toEqual([]);
    expect(await auditedFields('inspection_request', requestId)).not.toHaveProperty(
      'state.after',
      'in_progress',
    );
  });

  describe('#1222 limits the tenant set', () => {
    const settableLimits: SettableLimits = {
      read: () => ({}),
      problemsWith: (_parameters, limits) =>
        limits['alpha'] === '0' ? [{ limitCode: 'alpha', message: 'Too low.' }] : [],
      apply: (parameters, limits) => ({ ...parameters, ...limits }),
    };

    function portsWith(tenantLimits: NonNullable<QualityPorts['tenantLimits']>) {
      const scoringMethods = createScoringRegistry();
      scoringMethods.register({
        ...startPorts.scoringMethods.get(REGISTERED_METHOD_KEY),
        settableLimits,
      });
      return { ...startPorts, scoringMethods, tenantLimits };
    }

    it('#1222 TC3 TC8 stores the parameters with the limits set for the standard and the branch', async () => {
      const { requestId } = await createUnitRequest(clerk());
      const asked: unknown[] = [];
      const ports = portsWith((_tx, scope) => {
        asked.push(scope);
        return Promise.resolve({ alpha: '7' });
      });
      await start(startBody(requestId), { ports });
      expect(asked).toEqual([
        {
          tenantId: clerk().tenantId,
          branchId: branchOf(home(), 0).id,
          standardCode: standardA.code,
          at: expect.any(Date),
        },
      ]);
      const [stored] = await storedInspections(requestId);
      expect(stored?.paramsSnapshot).toBe(canonicalParams({ ...STANDARD_PARAMETERS, alpha: '7' }));
    });

    it('#1222 TC14 refuses to start when the limits no longer fit the standard, and names them', async () => {
      const { requestId } = await createUnitRequest(clerk());
      const ports = portsWith(() => Promise.resolve({ alpha: '0' }));
      await expect(start(startBody(requestId), { ports })).rejects.toMatchObject({
        code: 'WRITE-001',
        fields: [
          {
            field: 'standardCode',
            message: `${inspectionErrors.limitsDoNotFit.message} alpha: Too low.`,
          },
        ],
      });
      expect(await storedInspections(requestId)).toEqual([]);
    });
  });

  describe('TC4 refusals leave the request unchanged', () => {
    const refusals: readonly {
      name: string;
      prepare: (requestId: string) => Promise<void>;
      overrides?: Record<string, unknown>;
      expected: Record<string, unknown>;
    }[] = [
      ...['requested', 'in_progress', 'decided'].map((state) => ({
        name: `a ${state} request is not ready`,
        prepare: (requestId: string) => setState(requestId, state),
        expected: {
          fields: [{ field: 'requestId', message: inspectionErrors.requestNotReady.message }],
        },
      })),
      {
        name: 'an unknown standard',
        prepare: async () => undefined,
        overrides: { standardCode: 'standard_unknown' },
        expected: {
          fields: [{ field: 'standardCode', message: inspectionErrors.unknownStandard.message }],
        },
      },
      {
        name: 'a standard whose method is not registered',
        prepare: async () => undefined,
        overrides: { standardCode: standardWithoutMethod.code },
        expected: {
          fields: [
            { field: 'standardCode', message: inspectionErrors.unknownScoringMethod.message },
          ],
        },
      },
      {
        name: 'a stale version is a conflict',
        prepare: async () => undefined,
        overrides: { expectedRequestVersion: 5 },
        expected: { code: 'WRITE-003' },
      },
    ];

    it.each(refusals)('FPI-09 TC4 $name', async (refusal) => {
      const { requestId } = await createUnitRequest(clerk());
      await refusal.prepare(requestId);
      const before = await storedRequest(requestId);
      await expect(start(startBody(requestId, refusal.overrides))).rejects.toMatchObject(
        refusal.expected,
      );
      expect(await storedRequest(requestId)).toEqual(before);
      expect(await storedInspections(requestId)).toEqual([]);
    });

    it('FPI-09 TC4 a second start under a new command id is refused', async () => {
      const { requestId } = await createUnitRequest(clerk());
      await start(startBody(requestId));
      await setState(requestId, 'ready');
      const before = await storedRequest(requestId);
      await expect(
        start(startBody(requestId, { expectedRequestVersion: before?.version })),
      ).rejects.toMatchObject({
        fields: [{ field: 'requestId', message: inspectionErrors.alreadyStarted.message }],
      });
      expect(await storedRequest(requestId)).toEqual(before);
      expect(await storedInspections(requestId)).toHaveLength(1);
      expect(await storedUnits(requestId)).toHaveLength(unitKeys().length);
    });

    it('FPI-09 TC4 reports a missing port as a wiring mistake', async () => {
      const { requestId } = await createUnitRequest(clerk());
      await expect(
        start(startBody(requestId), { ports: { scoringMethods: startPorts.scoringMethods } }),
      ).rejects.toThrow('standards');
      await expect(
        start(startBody(requestId), { ports: { standards: startPorts.standards } }),
      ).rejects.toThrow('scoringMethods');
      expect(await storedRequest(requestId)).toMatchObject({ version: 1 });
    });
  });

  it('FPI-09 TC5 starts once for a retry and refuses the same id with another body', async () => {
    const { requestId } = await createUnitRequest(clerk());
    const body = startBody(requestId);
    const first = await start(body);
    const replay = await start(body);
    expect(replay.data).toEqual(first.data);
    expect(await storedInspections(requestId)).toHaveLength(1);
    await expect(
      start({ ...body, standardCode: standardWithoutMethod.code }),
    ).rejects.toMatchObject({ code: 'idempotency_conflict' });
  });

  it('FPI-09 TC6 refuses a user without the save key and a branch outside the scope', async () => {
    const { requestId } = await createUnitRequest(clerk());
    const withoutKey = new Set(
      [...STARTER_GRANTED].filter((key) => key !== 'quality.inspection.save'),
    );
    await expect(start(startBody(requestId), { granted: withoutKey })).rejects.toMatchObject({
      code: 'AUTH-005',
    });
    const otherBranchUser = home().users.branch[1];
    if (!otherBranchUser) {
      throw new Error('the fixture needs a user on branch 1');
    }
    await expect(start(startBody(requestId), { user: otherBranchUser })).rejects.toMatchObject({
      code: 'AUTH-006',
    });
    expect(await storedInspections(requestId)).toEqual([]);
    expect(await storedRequest(requestId)).toMatchObject({ version: 1 });
  });

  it('FPI-09 TC7 reads each standard, class, zone and defect with the host words', () => {
    const setup = readInspectionSetup(startPorts);
    expect(setup.standards.map((standard) => standard.code)).toEqual([
      standardA.code,
      standardWithoutMethod.code,
    ]);
    expect(setup).toMatchObject(catalogue);
    expect(setup.standards[0]).not.toHaveProperty('parameters');
  });

  it('FPI-09 TC7 says so when the host wires no standards port', () => {
    expect(() => readInspectionSetup({ defectCatalogue: startPorts.defectCatalogue })).toThrow(
      'standards',
    );
  });
});
