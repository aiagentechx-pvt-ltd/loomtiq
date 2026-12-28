import {
  dispatchErrors,
  inventoryCommandErrors,
  shelfLifeErrors,
  stockCountErrors,
} from '@loomtiq/contracts';
import {
  changeStatusCommand,
  checkTrackingPack,
  describeHandlingUnits,
  describeStockLife,
  InventoryRefusal,
  lockStockToChangeStatus,
  lockStockToShip,
  readItemsKeptInUnits,
  readItemsTrackedByLot,
  readStockKeyPlaces,
  receiveStockCommand,
  shipCommand,
  shipHandlingUnitsCommand,
  stockStatesPackSchema,
  transferCommand,
} from '@loomtiq/inventory';
import { en } from '@loomtiq/i18n';
import { readItemsByCodes, readPartiesByCodes } from '@loomtiq/master-data';
import { companyIdOfBranch } from '@loomtiq/org';
import { readPackageIssueReasons } from '@loomtiq/purchasing';
import { createInspectionRequestCommand, readReceiptReleases } from '@loomtiq/quality';
import { readUnitsByCodes } from '@loomtiq/reference';
import { ShippingRefusal } from '@loomtiq/shipping';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { apparelEditionAt, editedApparelPack } from './edited-pack-support';
import { DEFAULT_EDITION } from './edition';
import {
  loadAllocationPolicy,
  loadStockStates,
  loadPackageWeightRules,
  loadStockCountRules,
  loadPackageTypes,
  loadPlaceZones,
  loadTrackingDefinitions,
} from './pack-source';
import { loadRestClosureReasons } from './rest-closure-pack-source';
import { buildModulePorts } from './ports';
import { readEntryDecimalsOrUnitList } from './unit-ports';
import type { FloorPushEvent } from '../push/floor-push';

describe('HOST-1 module ports', () => {
  it('HOST-1 TC3 nested adapters pass the call branch, company and command', async () => {
    const ports = buildModulePorts({
      db: {} as never,
      resolver: { resolve: () => Promise.reject(new Error('not used')) },
    });
    const branchId = '01900000-0000-7000-8000-0000000000b1';
    const companyId = '01900000-0000-7000-8000-0000000000c1';
    const receiveBody = { commandId: '01900000-0000-7000-8000-0000000000d1' };
    const requestBody = { commandId: '01900000-0000-7000-8000-0000000000d2' };
    const statusBody = { commandId: '01900000-0000-7000-8000-0000000000d3' };
    const nested: { factory: unknown; command: unknown }[] = [];

    const executeNested = async (factory: unknown, command: unknown) => {
      nested.push({ factory, command });
      return { ok: true };
    };

    await ports.purchasing.receiveStock({
      executeNested: executeNested as never,
      branchId,
      companyId,
      command: receiveBody as never,
    });
    await ports.purchasing.createInspectionRequest({
      executeNested: executeNested as never,
      branchId,
      companyId,
      command: requestBody as never,
    });
    await ports.quality.changeStockStatus({
      executeNested: executeNested as never,
      branchId,
      command: statusBody,
    });

    expect(nested).toHaveLength(3);
    expect(nested[0]?.command).toBe(receiveBody);
    expect(nested[1]?.command).toBe(requestBody);
    expect(nested[2]?.command).toBe(statusBody);
    expect(factoryShape(nested[0]?.factory)).toEqual(
      factoryShape(receiveStockCommand({ branchId, ports: ports.inventory })),
    );
    expect(factoryShape(nested[1]?.factory)).toEqual(
      factoryShape(createInspectionRequestCommand({ branchId, companyId, ports: ports.quality })),
    );
    expect(factoryShape(nested[2]?.factory)).toEqual(
      factoryShape(changeStatusCommand({ branchId, ports: ports.inventory })),
    );
    expect(factoryShape(nested[0]?.factory).name).toBe('receive_stock');
    expect(factoryShape(nested[1]?.factory).name).toBe('create_inspection_request');
    expect(factoryShape(nested[2]?.factory).name).toBe('change_status');
  });

  it('INS-T09 TC1 the transfer port runs the transfer nested with the given branch and body, and places come from inventory', async () => {
    const ports = buildModulePorts({
      db: {} as never,
      resolver: { resolve: () => Promise.reject(new Error('not used')) },
    });
    const branchId = '01900000-0000-7000-8000-0000000000b1';
    const transferBody = { commandId: '01900000-0000-7000-8000-0000000000d4' };
    const nested: { factory: unknown; command: unknown }[] = [];
    const executeNested = async (factory: unknown, command: unknown) => {
      nested.push({ factory, command });
      return { ok: true };
    };

    await ports.quality.transferStock?.({
      executeNested: executeNested as never,
      branchId,
      command: transferBody,
    });

    expect(nested).toHaveLength(1);
    expect(nested[0]?.command).toBe(transferBody);
    expect(factoryShape(nested[0]?.factory)).toEqual(
      factoryShape(transferCommand({ branchId, ports: ports.inventory })),
    );
    expect(factoryShape(nested[0]?.factory).name).toBe('transfer');
    expect(ports.quality.lookupStockPlaces).toBe(readStockKeyPlaces);
  });

  it('#1280 TC1 purchasing asks quality which goods receipts were released', () => {
    const ports = buildModulePorts({
      db: {} as never,
      resolver: { resolve: () => Promise.reject(new Error('not used')) },
    });

    expect(ports.purchasing.findReceiptReleases).toBe(readReceiptReleases);
  });

  it('HOST-1 TC4 pack source returns resolved labels and rules that pass the schema', () => {
    const raw = JSON.parse(
      readFileSync(join(DEFAULT_EDITION.industry.root, 'inventory', 'stock-states.json'), 'utf8'),
    ) as unknown;
    const pack = stockStatesPackSchema.parse(raw);
    const resolved = loadStockStates();
    expect(resolved.rules).toEqual(pack.rules);
    expect(resolved.labels.map((label) => label.key)).toEqual(
      pack.labels.map((label) => label.key),
    );
    expect(resolved.labels.some((label) => label.label === 'QC pending')).toBe(true);
  });
});

describe('#109 tracking definitions', () => {
  const packRoots: string[] = [];

  afterAll(() => {
    packRoots.forEach((packRoot) => rmSync(packRoot, { recursive: true, force: true }));
  });

  function packWithInventoryFiles(files: Record<string, string>): string {
    const packRoot = mkdtempSync(join(tmpdir(), 'tracking-pack-'));
    packRoots.push(packRoot);
    mkdirSync(join(packRoot, 'inventory'));
    for (const [fileName, text] of Object.entries(files)) {
      writeFileSync(join(packRoot, 'inventory', fileName), text);
    }
    return packRoot;
  }

  const lengthAttribute = {
    code: 'attr_a',
    messageKey: 'pack.attribute.attr_a',
    appliesTo: ['handling_unit'],
    valueType: 'decimal',
    unitCode: 'MTR',
    sources: ['supplier'],
  };
  const boxType = {
    key: 'type_box',
    messageKey: 'pack.type.type_box',
    maxContentKeys: 1,
    requiredAttributes: ['attr_a'],
  };

  it('#109 TC1 the ports give inventory the apparel attributes and handling-unit types', () => {
    const ports = buildModulePorts({
      db: {} as never,
      resolver: { resolve: () => Promise.reject(new Error('not used')) },
    });
    const { attributes, handlingUnitTypes } = ports.inventory.trackingDefinitions();
    expect(attributes.map((attribute) => attribute.code)).toContain('shade');
    expect(handlingUnitTypes.map((type) => type.key)).toContain('roll');
    expect(checkTrackingPack(attributes, handlingUnitTypes)).toEqual([]);
  });

  it('#109 TC2 a handling-unit type that requires an undefined attribute stops the load', () => {
    const packRoot = packWithInventoryFiles({
      'attribute-definitions.json': JSON.stringify({ attributes: [lengthAttribute] }),
      'handling-unit-types.json': JSON.stringify({
        types: [{ ...boxType, requiredAttributes: ['attr_missing'] }],
      }),
    });
    expect(() => loadTrackingDefinitions(packRoot)).toThrow(
      /handling-unit-types\.json.*types\.0\.requiredAttributes\.0.*"attr_missing"/,
    );
  });

  it('#109 TC3 a pack without tracking files gives empty lists', () => {
    const packRoot = packWithInventoryFiles({});
    expect(loadTrackingDefinitions(packRoot)).toEqual({ attributes: [], handlingUnitTypes: [] });
  });

  it('#109 TC4 a file that is not valid JSON stops the load, naming the file', () => {
    const packRoot = packWithInventoryFiles({ 'attribute-definitions.json': '{ "attributes": [' });
    expect(() => loadTrackingDefinitions(packRoot)).toThrow(/attribute-definitions\.json.*JSON/);
  });

  it('#109 TC4 a decimal attribute with an unknown unit stops the load, naming the file', () => {
    const packRoot = packWithInventoryFiles({
      'attribute-definitions.json': JSON.stringify({
        attributes: [{ ...lengthAttribute, unitCode: 'NOT_A_UNIT' }],
      }),
    });
    expect(() => loadTrackingDefinitions(packRoot)).toThrow(
      /attribute-definitions\.json.*attributes\.0\.unitCode.*NOT_A_UNIT/,
    );
  });
});

describe('#111 purchasing package types', () => {
  const { purchasing } = buildModulePorts({
    db: {} as never,
    resolver: { resolve: () => Promise.reject(new Error('not used')) },
  });

  it('PUR-T08b the unit list is read through the reference module', () => {
    expect(purchasing.lookupUnits).toBe(readUnitsByCodes);
  });

  it('#966 TC3 the host tells purchasing which items are kept in handling units through inventory', () => {
    expect(purchasing.itemsKeptInUnits).toBe(readItemsKeptInUnits);
  });

  it('#1407 TC1 the host tells purchasing which items are tracked by lot through inventory', () => {
    expect(purchasing.itemsTrackedByLot).toBe(readItemsTrackedByLot);
  });

  it('#968 TC1 the host tells inventory how many decimals a unit may have at a branch', () => {
    const { inventory } = buildModulePorts({
      db: {} as never,
      resolver: { resolve: () => Promise.reject(new Error('not used')) },
    });

    expect(inventory.entryDecimals).toBe(readEntryDecimalsOrUnitList);
  });

  it('#285 TC1 the host wires the supplier and item lookups by code to master data', () => {
    expect(purchasing.lookupSuppliersByCode).toBe(readPartiesByCodes);
    expect(purchasing.lookupItemsByCode).toBe(readItemsByCodes);
  });

  it('#111 TC1 the apparel roll has a required actual length in MTR with 6 decimals', () => {
    const roll = purchasing.packageTypes().find((type) => type.typeKey === 'roll');
    expect(roll?.label).toBe('Roll');
    expect(roll?.attributes.find((attribute) => attribute.code === 'actual_length')).toEqual({
      code: 'actual_length',
      label: 'Actual length',
      valueType: 'decimal',
      unit: 'MTR',
      unitDecimals: 6,
      required: true,
      allowedValues: null,
    });
  });

  it('#111 TC2 a roll with no attributes is missing its actual length', () => {
    expect(purchasing.checkPackageAttributes('roll', [])).toEqual([
      { attributeCode: 'actual_length', problem: 'missing' },
    ]);
  });

  it('#111 TC2 a value inventory refuses is reported as invalid', () => {
    const tooManyDecimals = {
      code: 'actual_length',
      value: '1.1234567',
      unit: 'MTR',
      source: 'supplier',
    } as const;
    expect(purchasing.checkPackageAttributes('roll', [tooManyDecimals])).toEqual([
      { attributeCode: 'actual_length', problem: 'invalid' },
    ]);
  });

  it('#111 TC2 a roll with a fitting actual length has no problem', () => {
    const fitting = {
      code: 'actual_length',
      value: '120.5',
      unit: 'MTR',
      source: 'supplier',
    } as const;
    expect(purchasing.checkPackageAttributes('roll', [fitting])).toEqual([]);
  });

  it('#111 only attributes a supplier may state are offered on a package', () => {
    const codes = purchasing.packageTypes().flatMap((type) => type.attributes.map((a) => a.code));
    expect(new Set(codes)).toEqual(
      new Set([
        'actual_length',
        'actual_width',
        'shade_band',
        'cone_type',
        'cones_per_package',
        'weight_per_cone',
      ]),
    );
  });

  it('INV-M2-T05c TC2 lists only attributes a type carries when the pack names them', () => {
    const trackingDefinitions = loadTrackingDefinitions();
    const handlingUnitTypes = trackingDefinitions.handlingUnitTypes.map((type) => {
      if (type.key === 'roll') {
        return { ...type, attributes: ['actual_length'] };
      }
      if (type.key === 'carton') {
        return { ...type, attributes: ['shade_band'] };
      }
      if (type.key === 'cone') {
        return { ...type, attributes: undefined };
      }
      return type;
    });
    const packageTypes = loadPackageTypes(
      { attributes: trackingDefinitions.attributes, handlingUnitTypes },
      DEFAULT_EDITION.industry.root,
    );
    expect(
      packageTypes.find((type) => type.typeKey === 'roll')?.attributes.map((a) => a.code),
    ).toEqual(['actual_length']);
    expect(
      packageTypes.find((type) => type.typeKey === 'carton')?.attributes.map((a) => a.code),
    ).toEqual(['shade_band']);
    expect(
      packageTypes.find((type) => type.typeKey === 'cone')?.attributes.map((a) => a.code),
    ).toEqual([
      'cone_type',
      'cones_per_package',
      'weight_per_cone',
      'actual_length',
      'actual_width',
      'shade_band',
    ]);
  });

  it('#855 TC1 a package type says which types it may hold, as the pack has it', () => {
    const heldBy = new Map(
      purchasing.packageTypes().map(({ typeKey, mayContain }) => [typeKey, mayContain]),
    );
    expect(heldBy.get('pallet')).toEqual(expect.arrayContaining(['roll', 'cone', 'carton']));
    expect(heldBy.get('pallet')).not.toContain('pallet');
    expect(heldBy.get('carton')).toEqual(['cone']);
    expect(heldBy.get('roll')).toEqual([]);
  });

  it('PACK-T04 TC2 roll packages offer no cone attribute; carton and cone offer the three package-level ones', () => {
    const coneCodes = ['cone_type', 'cones_per_package', 'weight_per_cone'];
    const coneCodeSet = new Set(coneCodes);
    const packageTypes = purchasing.packageTypes();
    const codesOf = (typeKey: string) =>
      packageTypes.find((type) => type.typeKey === typeKey)?.attributes.map((a) => a.code) ?? [];
    expect(codesOf('roll').some((code) => coneCodeSet.has(code))).toBe(false);
    expect(codesOf('carton')).toEqual(coneCodes);
    expect(codesOf('cone')).toEqual(coneCodes);
  });
});

function factoryShape(factory: unknown): { module: string; name: string } {
  if (
    typeof factory !== 'object' ||
    factory === null ||
    !('module' in factory) ||
    !('name' in factory)
  ) {
    throw new Error('expected a command factory');
  }
  const record = factory as { module: unknown; name: unknown };
  if (typeof record.module !== 'string' || typeof record.name !== 'string') {
    throw new Error('expected module and name strings');
  }
  return { module: record.module, name: record.name };
}

describe('MRI-T19 allocation policy', () => {
  const packRoots: string[] = [];

  afterAll(() => {
    packRoots.forEach((packRoot) => rmSync(packRoot, { recursive: true, force: true }));
  });

  /** A copy of the apparel pack, with its allocation file replaced, or removed when no text is given. */
  function apparelPackWithAllocationFile(text: string | undefined): string {
    const packRoot = mkdtempSync(join(tmpdir(), 'allocation-pack-'));
    packRoots.push(packRoot);
    cpSync(DEFAULT_EDITION.industry.root, packRoot, { recursive: true });
    const filePath = join(packRoot, 'inventory', 'allocation-policy.json');
    if (text === undefined) {
      rmSync(filePath);
    } else {
      writeFileSync(filePath, text);
    }
    return packRoot;
  }

  const noOneResolves = { resolve: () => Promise.reject(new Error('not used')) };

  it('MRI-T19 TC1 the apparel ports give the default policy that takes the first in first', () => {
    const ports = buildModulePorts({ db: {} as never, resolver: noOneResolves });
    const pack = ports.inventory.allocationPolicy?.();
    const policy = pack?.policies.find((candidate) => candidate.id === pack.defaultPolicyId);
    expect(policy?.id).toBe('apparel_default');
    expect(policy?.order).toEqual(['first_in']);
  });

  it('MRI-T19 TC2 a pack without the file gives inventory no policy port', () => {
    const edition = apparelEditionAt(apparelPackWithAllocationFile(undefined));
    const ports = buildModulePorts({ db: {} as never, resolver: noOneResolves, edition });
    expect(ports.inventory.allocationPolicy).toBeUndefined();
  });

  it('MRI-T19 TC3 an invalid file stops the load, naming the file', () => {
    const packRoot = apparelPackWithAllocationFile(
      JSON.stringify({ defaultPolicyId: 'policy_a', policies: [] }),
    );
    expect(() => loadAllocationPolicy(packRoot)).toThrow(/allocation-policy\.json.*policies/);
  });

  it('MRI-T19 TC3 a file that is not valid JSON stops the load, naming the file', () => {
    const packRoot = apparelPackWithAllocationFile('{ "policies": [');
    expect(() => loadAllocationPolicy(packRoot)).toThrow(/allocation-policy\.json.*JSON/);
  });
});

describe('CNT-T13 stock count rules', () => {
  const packRoots: string[] = [];

  afterAll(() => {
    packRoots.forEach((packRoot) => rmSync(packRoot, { recursive: true, force: true }));
  });

  function apparelPackWithStockCountFile(text: string | undefined): string {
    const packRoot = mkdtempSync(join(tmpdir(), 'stock-count-pack-'));
    packRoots.push(packRoot);
    cpSync(DEFAULT_EDITION.industry.root, packRoot, { recursive: true });
    const filePath = join(packRoot, 'inventory', 'stock-count.json');
    if (text === undefined) {
      rmSync(filePath);
    } else {
      writeFileSync(filePath, text);
    }
    return packRoot;
  }

  const noOneResolves = { resolve: () => Promise.reject(new Error('not used')) };

  it('CNT-T13 TC4 the apparel ports give a count limit of five thousand lines', () => {
    const ports = buildModulePorts({ db: {} as never, resolver: noOneResolves });
    expect(ports.inventory.stockCountRules?.()).toEqual({ maxLines: 5000 });
  });

  it('CNT-T13 TC4 a pack without the file gives inventory no stock count rules port', () => {
    const edition = apparelEditionAt(apparelPackWithStockCountFile(undefined));
    const ports = buildModulePorts({ db: {} as never, resolver: noOneResolves, edition });
    expect(ports.inventory.stockCountRules).toBeUndefined();
  });

  it('CNT-T13 TC4 a line limit above the ceiling stops the load, naming the file', () => {
    const packRoot = apparelPackWithStockCountFile(JSON.stringify({ maxLines: 6000 }));
    expect(() => loadStockCountRules(packRoot)).toThrow(/stock-count\.json.*maxLines/);
  });

  it('CNT-T13 TC4 a zero line limit stops the load, naming the file', () => {
    const packRoot = apparelPackWithStockCountFile(JSON.stringify({ maxLines: 0 }));
    expect(() => loadStockCountRules(packRoot)).toThrow(/stock-count\.json.*maxLines/);
  });
});

describe('#1763 hold reasons', () => {
  const noOneResolves = { resolve: () => Promise.reject(new Error('not used')) };

  it('#1763 TC1 gives inventory the reasons of the apparel pack with their English words', () => {
    const { inventory } = buildModulePorts({ db: {} as never, resolver: noOneResolves });
    const codes = inventory.holdReasons?.().reasons.map((reason) => reason.code);

    expect(codes).toContain('damage_suspected');
    expect(Object.keys(inventory.holdReasonLabels?.() ?? {})).toEqual(codes);
    expect(inventory.holdReasonLabels?.()).toMatchObject({ damage_suspected: 'Damage suspected' });
  });

  it('#1763 TC2 starts without the topic, and gives inventory no reasons', () => {
    const packRoot = editedApparelPack([]);
    try {
      rmSync(join(packRoot, 'inventory', 'hold-reasons.json'));
      const { inventory } = buildModulePorts({
        db: {} as never,
        resolver: noOneResolves,
        edition: apparelEditionAt(packRoot),
      });

      expect(inventory.holdReasons).toBeUndefined();
      expect(inventory.holdReasonLabels).toBeUndefined();
    } finally {
      rmSync(packRoot, { recursive: true, force: true });
    }
  });

  it('#1763 a reason with no words stops the start, naming the key', () => {
    const packRoot = editedApparelPack([
      { file: 'i18n/en.json', was: 'holdReason.recount', now: 'holdReason.other' },
    ]);
    try {
      expect(() =>
        buildModulePorts({
          db: {} as never,
          resolver: noOneResolves,
          edition: apparelEditionAt(packRoot),
        }),
      ).toThrow('pack.apparel.holdReason.recount');
    } finally {
      rmSync(packRoot, { recursive: true, force: true });
    }
  });
});

describe('#931 place zones', () => {
  const noOneResolves = { resolve: () => Promise.reject(new Error('not used')) };

  it('#931 TC5 the apparel ports give inventory the zones of the pack, to the write and read sides alike', () => {
    const ports = buildModulePorts({ db: {} as never, resolver: noOneResolves });
    const zoneKeys = loadPlaceZones()?.zones.map((zone) => zone.key);
    expect(zoneKeys).toEqual(['general', 'quarantine']);
    expect(ports.inventory.placeZones?.().zones.map((zone) => zone.key)).toEqual(zoneKeys);
  });

  it('#931 TC5 a pack without the file gives inventory no zones port', () => {
    const packRoot = mkdtempSync(join(tmpdir(), 'place-zones-pack-'));
    try {
      cpSync(DEFAULT_EDITION.industry.root, packRoot, { recursive: true });
      rmSync(join(packRoot, 'inventory', 'place-zones.json'));
      const ports = buildModulePorts({
        db: {} as never,
        resolver: noOneResolves,
        edition: apparelEditionAt(packRoot),
      });
      expect(ports.inventory.placeZones).toBeUndefined();
    } finally {
      rmSync(packRoot, { recursive: true, force: true });
    }
  });
});

describe('RCV-T18 package weight rules', () => {
  const packRoots: string[] = [];

  afterAll(() => {
    packRoots.forEach((packRoot) => rmSync(packRoot, { recursive: true, force: true }));
  });

  /** A copy of the apparel pack, with its package weight file replaced, or removed when no text is given. */
  function apparelPackWithWeightFile(text: string | undefined): string {
    const packRoot = mkdtempSync(join(tmpdir(), 'package-weight-pack-'));
    packRoots.push(packRoot);
    cpSync(DEFAULT_EDITION.industry.root, packRoot, { recursive: true });
    const filePath = join(packRoot, 'purchasing', 'package-weight.json');
    if (text === undefined) {
      rmSync(filePath);
    } else {
      writeFileSync(filePath, text);
    }
    return packRoot;
  }

  const noOneResolves = { resolve: () => Promise.reject(new Error('not used')) };

  it('RCV-T18 TC1 the apparel ports give two percent either way and five reasons in English', () => {
    const ports = buildModulePorts({ db: {} as never, resolver: noOneResolves });
    const rules = ports.purchasing.packageWeightRules?.();
    expect(rules?.grossWeightTolerance).toEqual({ overPercent: '2', underPercent: '2' });
    expect(rules?.reasons).toEqual([
      { code: 'moisture', label: 'Moisture in the material' },
      { code: 'packing_material_differs', label: 'Packing material differs' },
      { code: 'length_differs', label: 'Length differs from the label' },
      { code: 'declared_in_error', label: 'Supplier declared it wrongly' },
      { code: 'damaged_package', label: 'Damaged package' },
    ]);
  });

  it('RCV-T18 TC2 a pack without the file gives purchasing no weight rules port', () => {
    const edition = apparelEditionAt(apparelPackWithWeightFile(undefined));
    const ports = buildModulePorts({ db: {} as never, resolver: noOneResolves, edition });
    expect(ports.purchasing.packageWeightRules).toBeUndefined();
  });

  it('RCV-T18 TC2 an invalid file stops the load, naming the file', () => {
    const packRoot = apparelPackWithWeightFile(JSON.stringify({ reasons: [] }));
    expect(() => loadPackageWeightRules(packRoot)).toThrow(
      /package-weight\.json.*grossWeightTolerance/,
    );
  });

  it('RCV-T18 TC2 a reason with no English text stops the load, naming the key', () => {
    const packRoot = apparelPackWithWeightFile(
      JSON.stringify({
        grossWeightTolerance: { overPercent: '2', underPercent: '2' },
        reasons: [{ code: 'reason_a', messageKey: 'pack.apparel.weightReason.reason_a' }],
      }),
    );
    expect(() => loadPackageWeightRules(packRoot)).toThrow(/pack\.apparel\.weightReason\.reason_a/);
  });

  it('RCV-T18 TC3 quality answers no findings for a source that is not a goods receipt line of purchasing', async () => {
    const ports = buildModulePorts({ db: {} as never, resolver: noOneResolves });
    const id = '01900000-0000-7000-8000-0000000000e1';
    const answer = (module: string, type: string) =>
      ports.quality.receivingFindings?.({} as never, { module, type, id, lineId: id });
    expect(await answer('purchasing', 'expected_receipt')).toEqual([]);
    expect(await answer('inventory', 'goods_receipt')).toEqual([]);
  });
});

describe('#963 quality ports', () => {
  const noOneResolves = { resolve: () => Promise.reject(new Error('not used')) };

  it('#963 TC1 the apparel ports give quality its default standard, its defect words and the four-point method', () => {
    const { quality } = buildModulePorts({ db: {} as never, resolver: noOneResolves });

    expect(quality.standards?.().map((entry) => entry.standard.code)).toEqual(['four_point_woven']);
    expect(quality.defectCatalogue?.().severityClasses.map((entry) => entry.label)).toEqual([
      '1 point',
      '2 points',
      '3 points',
      '4 points',
    ]);
    expect(quality.scoringMethods?.get('four_point').key).toBe('four_point');
  });
});

/** Module ports whose floor push is the given function. */
function portsPushingTo(push: (event: FloorPushEvent) => Promise<void>) {
  return buildModulePorts({
    db: {} as never,
    resolver: { resolve: () => Promise.reject(new Error('not used')) },
    floorPush: push,
  });
}

/** A floor push that keeps every event it is given. */
function collecting(events: FloorPushEvent[]) {
  return (event: FloorPushEvent) => {
    events.push(event);
    return Promise.resolve();
  };
}

describe('PUSH-T04b vehicle arrived', () => {
  it('PUSH-T04b TC2 sends the vehicle-arrived push to the receivers of the branch', async () => {
    const events: FloorPushEvent[] = [];
    const ports = portsPushingTo(collecting(events));

    await ports.gate.vehicleArrived?.({
      tenantId: '01900000-0000-7000-8000-0000000000a1',
      branchId: '01900000-0000-7000-8000-0000000000b1',
      gateVisitId: '01900000-0000-7000-8000-0000000000e1',
      vehicleRef: 'TRK-4471',
    });

    expect(events).toEqual([
      {
        tenantId: '01900000-0000-7000-8000-0000000000a1',
        branchId: '01900000-0000-7000-8000-0000000000b1',
        permissionKey: 'purchasing.goods-receipt.save',
        eventKey: 'vehicle_arrived',
        eventId: '01900000-0000-7000-8000-0000000000e1',
        variables: { vehicle: 'TRK-4471' },
        screen: 'gate.arrivals',
      },
    ]);
  });

  it('PUSH-T04b TC2 without a floor push the gate tells nobody', () => {
    const ports = buildModulePorts({
      db: {} as never,
      resolver: { resolve: () => Promise.reject(new Error('not used')) },
    });

    expect(ports.gate.vehicleArrived).toBeUndefined();
  });

  it('PUSH-T04b TC3 the catalogue has the vehicle-arrived title and body', () => {
    expect(en['push.vehicle_arrived.title']).toBe('Vehicle at the gate');
    expect(en['push.vehicle_arrived.body']).toContain('{vehicle}');
  });
});

describe('PUSH-T04c inspection requested', () => {
  const request = {
    tenantId: '01900000-0000-7000-8000-0000000000a1',
    branchId: '01900000-0000-7000-8000-0000000000b1',
    requestId: '01900000-0000-7000-8000-0000000000f1',
    number: 'INSP-00007',
  };

  it('PUSH-T04c TC2 pushes the new request to the people who move material to inspection', async () => {
    const events: FloorPushEvent[] = [];

    await portsPushingTo(collecting(events)).quality.inspectionRequested?.(request);

    expect(events).toEqual([
      {
        tenantId: request.tenantId,
        branchId: request.branchId,
        permissionKey: 'quality.inspection-move.save',
        eventKey: 'inspection_requested',
        eventId: request.requestId,
        variables: { number: 'INSP-00007' },
        screen: 'quality.worklist',
      },
    ]);
  });

  it('PUSH-T04c TC2 a failed push does not reach the command that made the request', async () => {
    const ports = portsPushingTo(() => Promise.reject(new Error('push down')));

    await expect(ports.quality.inspectionRequested?.(request)).resolves.toBeUndefined();
  });

  it('PUSH-T04c TC3 the catalogue has the inspection-requested title and body', () => {
    expect(en['push.inspection_requested.title']).toBe('Inspection requested');
    expect(en['push.inspection_requested.body']).toContain('{number}');
  });
});

describe('PUSH-T04d count awaiting review', () => {
  const count = {
    tenantId: '01900000-0000-7000-8000-0000000000a1',
    branchId: '01900000-0000-7000-8000-0000000000b1',
    stockCountId: '01900000-0000-7000-8000-0000000000c9',
    number: 'CNT-00012',
  };

  it('PUSH-T04d TC2 pushes the count to the people who approve counts at the branch', async () => {
    const events: FloorPushEvent[] = [];
    const ports = portsPushingTo(collecting(events));

    await ports.inventory.countAwaitingReview?.(count);

    expect(events).toEqual([
      {
        tenantId: count.tenantId,
        branchId: count.branchId,
        permissionKey: 'inventory.stock-count.approve',
        eventKey: 'count_awaiting_review',
        eventId: count.stockCountId,
        variables: { number: 'CNT-00012' },
        screen: 'inventory.count-review',
      },
    ]);
  });

  it('PUSH-T04d TC3 the catalogue has the count-review title and body', () => {
    expect(en['push.count_awaiting_review.title']).toBe('Count ready for review');
    expect(en['push.count_awaiting_review.body']).toContain('{number}');
  });
});

describe('FGD-T14 shipping ports', () => {
  const branchId = '01900000-0000-7000-8000-0000000000b1';
  const companyId = '01900000-0000-7000-8000-0000000000c1';
  const shipBody = { commandId: '01900000-0000-7000-8000-0000000000d5' };
  const shipUnitsBody = { commandId: '01900000-0000-7000-8000-0000000000d6' };

  function shippingPortsOf() {
    return buildModulePorts({
      db: {} as never,
      resolver: { resolve: () => Promise.reject(new Error('not used')) },
    });
  }

  /** A nested run that fails with the given error. */
  const refusingWith = (error: Error) => () => Promise.reject(error);

  it('FGD-T14 TC1 the ship ports run inventory ship and ship-units nested with the given body, and reads come from inventory and org', async () => {
    const ports = shippingPortsOf();
    const nested: { factory: unknown; command: unknown }[] = [];
    const executeNested = async (factory: unknown, command: unknown) => {
      nested.push({ factory, command });
      return { ok: true };
    };

    await ports.shipping.shipStock({
      executeNested: executeNested as never,
      branchId,
      companyId,
      command: shipBody as never,
    });
    await ports.shipping.shipUnits({
      executeNested: executeNested as never,
      branchId,
      companyId,
      command: shipUnitsBody as never,
    });

    expect(nested.map((call) => call.command)).toEqual([shipBody, shipUnitsBody]);
    expect(factoryShape(nested[0]?.factory)).toEqual(
      factoryShape(shipCommand({ branchId, ports: ports.inventory })),
    );
    expect(factoryShape(nested[1]?.factory)).toEqual(
      factoryShape(shipHandlingUnitsCommand({ branchId, ports: ports.inventory })),
    );
    expect(ports.shipping.describeHandlingUnits).toBe(describeHandlingUnits);
    expect(ports.shipping.companyOfBranch).toBe(companyIdOfBranch);
    expect(ports.shipping.entryDecimals).toBe(ports.inventory.entryDecimals);
  });

  it('#1233 TC3 a gate-out and a receipt rejection lock their stock through inventory', () => {
    const ports = shippingPortsOf();

    expect(ports.shipping.lockStockToShip).toBe(lockStockToShip);
    expect(ports.quality.lockStockToReject).toBe(lockStockToChangeStatus);
  });

  it('FGD-T14 TC2 a nested insufficient stock reaches the guard as dispatch_stock_gone on the dispatch, with inventory detail', async () => {
    const ports = shippingPortsOf();
    const shortage = new InventoryRefusal(
      inventoryCommandErrors.insufficientStock.code,
      'lines.0.quantity',
      inventoryCommandErrors.insufficientStock.message,
      'stock key key_a has 0 unreserved',
    );

    const failure = await ports.shipping
      .shipStock({
        executeNested: refusingWith(shortage) as never,
        branchId,
        companyId,
        command: shipBody as never,
      })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ShippingRefusal);
    const body = failure instanceof ShippingRefusal ? failure.toBody() : null;
    expect(body).toMatchObject({ code: dispatchErrors.dispatchStockGone.code });
    expect(body?.fields?.[0]?.field).toBe('dispatchId');
    expect(body?.fields?.[0]?.message).toContain('stock key key_a has 0 unreserved');
  });

  it('FGD-T14 TC2 a nested count freeze on whole units reaches the guard as dispatch_place_counting', async () => {
    const ports = shippingPortsOf();
    const frozen = new InventoryRefusal(
      stockCountErrors.stockFrozen.code,
      'lines.0.stockKeyId',
      stockCountErrors.stockFrozen.message,
      'count CNT-00001 freezes place FG-01',
    );

    const failure = await ports.shipping
      .shipUnits({
        executeNested: refusingWith(frozen) as never,
        branchId,
        companyId,
        command: shipUnitsBody as never,
      })
      .catch((error: unknown) => error);

    const body = failure instanceof ShippingRefusal ? failure.toBody() : null;
    expect(body).toMatchObject({ code: dispatchErrors.dispatchPlaceCounting.code });
    expect(body?.fields?.[0]?.message).toContain('count CNT-00001 freezes place FG-01');
  });

  it('#1557 TC1 a nested expired lot reaches the guard as stock_expired on the dispatch, with inventory detail', async () => {
    const ports = shippingPortsOf();
    const expired = new InventoryRefusal(
      shelfLifeErrors.stockExpired.code,
      'lines.0.handlingUnitId',
      shelfLifeErrors.stockExpired.message,
      'L-1, 2026-12-24',
    );

    const failure = await ports.shipping
      .shipUnits({
        executeNested: refusingWith(expired) as never,
        branchId,
        companyId,
        command: shipUnitsBody as never,
      })
      .catch((error: unknown) => error);

    const body = failure instanceof ShippingRefusal ? failure.toBody() : null;
    expect(body).toMatchObject({
      code: shelfLifeErrors.stockExpired.code,
      fields: [{ field: 'dispatchId', message: expect.stringContaining('L-1, 2026-12-24') }],
    });
  });

  it('#1557 TC4 the life of stock comes from inventory', () => {
    expect(shippingPortsOf().shipping.describeStockLife).toBe(describeStockLife);
  });

  it('FGD-T14 TC2 every other nested failure passes through unchanged', async () => {
    const ports = shippingPortsOf();
    const otherRefusal = new InventoryRefusal(
      inventoryCommandErrors.quantityTooPrecise.code,
      'lines.0.quantity',
      inventoryCommandErrors.quantityTooPrecise.message,
      '1.5',
    );
    const plainFailure = new Error('connection lost');

    for (const thrown of [otherRefusal, plainFailure]) {
      const failure = await ports.shipping
        .shipStock({
          executeNested: refusingWith(thrown) as never,
          branchId,
          companyId,
          command: shipBody as never,
        })
        .catch((error: unknown) => error);
      expect(failure).toBe(thrown);
    }
  });
});

describe('#1754 package issue reasons', () => {
  let packRoot: string;

  beforeEach(() => {
    packRoot = mkdtempSync(join(tmpdir(), 'package-issue-pack-'));
    cpSync(DEFAULT_EDITION.industry.root, packRoot, { recursive: true });
  });

  afterEach(() => {
    rmSync(packRoot, { recursive: true, force: true });
  });

  function reasonsOf(edition = DEFAULT_EDITION) {
    const resolver = { resolve: () => Promise.reject(new Error('not used')) };
    const ports = buildModulePorts({ db: {} as never, resolver, edition });
    return readPackageIssueReasons(ports.purchasing).rows;
  }

  it('#1754 TC1 serves the reasons of the edition', () => {
    expect(reasonsOf()).toEqual([
      { code: 'damaged', label: 'Damaged' },
      { code: 'wet', label: 'Wet' },
      { code: 'unlabelled', label: 'No label' },
      { code: 'open', label: 'Open or torn' },
    ]);
  });

  it('#1754 TC2 starts without the topic and then offers no reasons', () => {
    rmSync(join(packRoot, 'purchasing', 'package-issue-reasons.json'));

    expect(reasonsOf(apparelEditionAt(packRoot))).toEqual([]);
  });

  it('stops the start at a reason with no English text, naming the key', () => {
    const messageKey = 'pack.apparel.packageIssueReason.reason_a';
    writeFileSync(
      join(packRoot, 'purchasing', 'package-issue-reasons.json'),
      JSON.stringify({ reasons: [{ code: 'reason_a', messageKey }] }),
    );

    expect(() => reasonsOf(apparelEditionAt(packRoot))).toThrow(messageKey);
  });
});

describe('#2100 rest closure reasons', () => {
  const packRoots: string[] = [];
  const noOneResolves = { resolve: () => Promise.reject(new Error('not used')) };

  afterAll(() => {
    packRoots.forEach((packRoot) => rmSync(packRoot, { recursive: true, force: true }));
  });

  /** A copy of the apparel pack, with its rest-closure file replaced, or removed when no text is given. */
  function apparelPackWithRestClosureFile(text: string | undefined): string {
    const packRoot = mkdtempSync(join(tmpdir(), 'rest-closure-pack-'));
    packRoots.push(packRoot);
    cpSync(DEFAULT_EDITION.industry.root, packRoot, { recursive: true });
    const filePath = join(packRoot, 'purchasing', 'rest-closure.json');
    if (text === undefined) {
      rmSync(filePath);
    } else {
      writeFileSync(filePath, text);
    }
    return packRoot;
  }

  it('#2100 TC1 the apparel pack loads three rest closure reasons with their English words', () => {
    expect(loadRestClosureReasons(DEFAULT_EDITION.industry.root)).toEqual([
      { code: 'supplier_will_not_deliver', label: 'The supplier will not deliver the rest' },
      { code: 'buyer_cancelled', label: 'The buyer cancelled the rest' },
      { code: 'delivered_elsewhere', label: 'Delivered another way' },
    ]);
  });

  it('#2100 TC2 a pack without the file gives none, and the port gives an empty list', () => {
    const packRoot = apparelPackWithRestClosureFile(undefined);
    const edition = apparelEditionAt(packRoot);
    const ports = buildModulePorts({ db: {} as never, resolver: noOneResolves, edition });
    expect(loadRestClosureReasons(packRoot)).toBeUndefined();
    expect(ports.purchasing.restClosureReasons?.() ?? []).toEqual([]);
  });

  it('#2100 TC3 a reason with no English text stops the load, naming the key', () => {
    const packRoot = apparelPackWithRestClosureFile(
      JSON.stringify({
        reasons: [{ code: 'reason_a', messageKey: 'pack.apparel.restReason.reason_a' }],
      }),
    );
    expect(() => loadRestClosureReasons(packRoot)).toThrow(/pack\.apparel\.restReason\.reason_a/);
  });

  it('#2100 TC4 a file that does not match the topic schema stops the load, naming the field', () => {
    const packRoot = apparelPackWithRestClosureFile(JSON.stringify({ reasons: [] }));
    expect(() => loadRestClosureReasons(packRoot)).toThrow(/rest-closure\.json.*reasons/);
  });

  it('#2100 TC5 the wired ports answer the loaded rest closure reasons', () => {
    const ports = buildModulePorts({ db: {} as never, resolver: noOneResolves });
    expect(ports.purchasing.restClosureReasons?.()).toEqual(
      loadRestClosureReasons(DEFAULT_EDITION.industry.root),
    );
  });
});
