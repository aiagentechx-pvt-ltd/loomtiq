import {
  changeStatusCommand,
  checkTrackingPack,
  receiveStockCommand,
  stockStatesPackSchema,
} from '@loomtiq/inventory';
import { createInspectionRequestCommand } from '@loomtiq/quality';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  DEFAULT_APPAREL_PACK_ROOT,
  loadApparelStockStates,
  loadTrackingDefinitions,
} from './pack-source';
import { buildModulePorts } from './ports';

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
      factoryShape(
        createInspectionRequestCommand({ branchId, companyId, ports: ports.quality }),
      ),
    );
    expect(factoryShape(nested[2]?.factory)).toEqual(
      factoryShape(changeStatusCommand({ branchId, ports: ports.inventory })),
    );
    expect(factoryShape(nested[0]?.factory).name).toBe('receive_stock');
    expect(factoryShape(nested[1]?.factory).name).toBe('create_inspection_request');
    expect(factoryShape(nested[2]?.factory).name).toBe('change_status');
  });

  it('HOST-1 TC4 pack source returns resolved labels and rules that pass the schema', () => {
    const raw = JSON.parse(
      readFileSync(join(DEFAULT_APPAREL_PACK_ROOT, 'inventory', 'stock-states.json'), 'utf8'),
    ) as unknown;
    const pack = stockStatesPackSchema.parse(raw);
    const resolved = loadApparelStockStates();
    expect(resolved.rules).toEqual(pack.rules);
    expect(resolved.labels.map((label) => label.key)).toEqual(pack.labels.map((label) => label.key));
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
