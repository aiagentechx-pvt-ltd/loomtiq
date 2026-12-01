import {
  changeStatusCommand,
  receiveStockCommand,
  stockStatesPackSchema,
} from '@loomtiq/inventory';
import { createInspectionRequestCommand } from '@loomtiq/quality';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_APPAREL_PACK_ROOT, loadApparelStockStates } from './pack-source';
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
