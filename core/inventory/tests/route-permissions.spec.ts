import 'reflect-metadata';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { permissionKey, REQUIRED_PERMISSION } from '@loomtiq/auth';
import { AllocationController } from '../api/allocation.controller';
import { HandlingUnitController } from '../api/handling-unit.controller';
import { WriteErrorFilter } from '../api/write-error.filter';
import { InventoryController } from '../api/inventory.controller';
import { MaterialRequestController } from '../api/material-request.controller';
import { MeasuresController } from '../api/measures.controller';
import { MovementController } from '../api/movement.controller';
import { StockCountController } from '../api/stock-count.controller';
import { coreMovementTypes } from '../domain/movement-type';
import { permissions } from '../domain/permissions';

function requiredKey(controller: object, method: string): unknown {
  const handler = (controller as Record<string, unknown>)[method];
  return Reflect.getMetadata(REQUIRED_PERMISSION, handler as object);
}

const byKey = new Map(permissions.map((definition) => [permissionKey(definition), definition]));

const movementRoutes: ReadonlyArray<{ method: string; typeKey: string }> = [
  { method: 'receiveStock', typeKey: 'receipt' },
  { method: 'putAway', typeKey: 'put_away' },
  { method: 'transfer', typeKey: 'transfer' },
  { method: 'adjust', typeKey: 'adjustment' },
  { method: 'changeStatus', typeKey: 'status_change' },
  { method: 'issueToProduction', typeKey: 'issue_production' },
  { method: 'returnFromProduction', typeKey: 'return_production' },
  { method: 'generalIssue', typeKey: 'issue_general' },
  { method: 'ship', typeKey: 'ship' },
  { method: 'scrap', typeKey: 'scrap' },
  { method: 'openingBalance', typeKey: 'opening_balance' },
  { method: 'productionReport', typeKey: 'production' },
  { method: 'reverseMovement', typeKey: 'reversal' },
];

describe('inventory routes check their own action', () => {
  it.each(
    movementRoutes.map(({ method, typeKey }) => {
      const type = coreMovementTypes.find((candidate) => candidate.key === typeKey);
      if (type === undefined) {
        throw new Error(`missing movement type ${typeKey}`);
      }
      return [method, type.permissionKey] as const;
    }),
  )('INV-T28 TC1 %s requires %s', (method, key) => {
    expect(requiredKey(MovementController.prototype, method)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
    const definition = byKey.get(key);
    if (definition === undefined) {
      throw new Error(`missing permission ${key}`);
    }
    expect(definition.group).toBe('transaction');
  });

  it.each([
    ['createLocation', 'inventory.location.save'],
    ['setTrackingPolicy', 'inventory.tracking-policy.save'],
    ['stockStateLabels', 'inventory.stock.view'],
    ['stockSummary', 'inventory.stock.view'],
    ['stock', 'inventory.stock.view'],
    ['stockLine', 'inventory.stock.view'],
    ['pickOrder', 'inventory.stock.view'],
    ['ledger', 'inventory.ledger.view'],
    ['locations', 'inventory.stock.view'],
    ['placeRack', 'inventory.stock.view'],
  ] as const)('INV-T28 TC1 %s requires %s', (method, key) => {
    expect(requiredKey(InventoryController.prototype, method)).toBe(key);
    expect(permissions.map(permissionKey)).toContain(key);
    const definition = byKey.get(key);
    if (definition === undefined) {
      throw new Error(`missing permission ${key}`);
    }
    if (
      method === 'ledger' ||
      method.startsWith('stock') ||
      method === 'pickOrder' ||
      method === 'locations' ||
      method === 'placeRack'
    ) {
      expect(definition.group).toBe('report');
    } else {
      expect(definition.group).toBe('transaction');
    }
  });
  it.each([
    [MaterialRequestController, 'raise', 'inventory.material-request.save'],
    [MaterialRequestController, 'cancel', 'inventory.material-request.cancel'],
    [MaterialRequestController, 'issue', 'inventory.issue-production.save'],
    [MaterialRequestController, 'issueUnits', 'inventory.issue-production.save'],
    [MaterialRequestController, 'list', 'inventory.material-request.view'],
    [MaterialRequestController, 'one', 'inventory.material-request.view'],
    [MaterialRequestController, 'reservations', 'inventory.material-request.view'],
    [AllocationController, 'proposal', 'inventory.allocation.save'],
    [AllocationController, 'allocate', 'inventory.allocation.save'],
    [AllocationController, 'release', 'inventory.allocation.cancel'],
    [AllocationController, 'board', 'inventory.material-request.view'],
    [AllocationController, 'summary', 'inventory.material-request.view'],
  ] as const)('MRI-T13 TC1 %s.%s requires %s', (controller, method, key) => {
    expect(requiredKey(controller.prototype, method)).toBe(key);
    const definition = byKey.get(key);
    if (definition === undefined) {
      throw new Error(`missing permission ${key}`);
    }
    expect(definition.group).toBe('transaction');
  });

  it('#1552 the pick order route comes before the stock line route, which would match its path', () => {
    const methods = Object.getOwnPropertyNames(InventoryController.prototype);
    expect(methods.indexOf('pickOrder')).toBeLessThan(methods.indexOf('stockLine'));
  });

  it('FGD-T20 TC4 the item picker is read behind the stock view permission, which a finishing user holds', () => {
    expect(requiredKey(InventoryController.prototype, 'items')).toBe('inventory.stock.view');
    expect(byKey.get('inventory.stock.view')?.group).toBe('report');
  });

  it('#1277 TC5 the stock measures are read behind the stock view permission', () => {
    expect(requiredKey(MeasuresController.prototype, 'stockMeasures')).toBe('inventory.stock.view');
  });

  it('#1278 TC5 the count measures are read behind the stock count view permission', () => {
    expect(requiredKey(MeasuresController.prototype, 'countMeasures')).toBe(
      'inventory.stock-count.view',
    );
  });

  it.each(['stockAge', 'idleStock'])(
    '#1785 TC1 the route %s is read behind the stock view permission',
    (method) => {
      expect(requiredKey(MeasuresController.prototype, method)).toBe('inventory.stock.view');
    },
  );

  it('#1783 TC1 the zone fill is read behind the stock view, the accuracy behind the stock counts', () => {
    expect(requiredKey(MeasuresController.prototype, 'zoneFill')).toBe('inventory.stock.view');
    expect(requiredKey(MeasuresController.prototype, 'countAccuracy')).toBe(
      'inventory.stock-count.view',
    );
  });

  it('INS-T03 TC4 a request history is read behind the request view permission', () => {
    expect(requiredKey(MaterialRequestController.prototype, 'history')).toBe(
      'inventory.material-request.view',
    );
  });

  it.each([
    [StockCountController, 'open', 'inventory.stock-count.save'],
    [StockCountController, 'record', 'inventory.stock-count.edit'],
    [StockCountController, 'finish', 'inventory.stock-count.edit'],
    [StockCountController, 'post', 'inventory.stock-count.approve'],
    [StockCountController, 'cancel', 'inventory.stock-count.cancel'],
    [StockCountController, 'list', 'inventory.stock-count.view'],
    [StockCountController, 'sheet', 'inventory.stock-count.view'],
    [StockCountController, 'review', 'inventory.stock-count.approve'],
  ] as const)('CNT-T07 TC4 %s.%s requires %s', (controller, method, key) => {
    expect(requiredKey(controller.prototype, method)).toBe(key);
    const definition = byKey.get(key);
    if (definition === undefined) {
      throw new Error(`missing permission ${key}`);
    }
    expect(definition.group).toBe('transaction');
  });

  it.each([
    ['handlingUnit', 'inventory.stock.view'],
    ['scan', 'inventory.stock.view'],
  ] as const)('INV-FA05 TC1 %s requires %s, a report permission', (method, key) => {
    expect(requiredKey(InventoryController.prototype, method)).toBe(key);
    expect(byKey.get(key)?.group).toBe('report');
  });

  it('INV-MV02 TC7 the movement read requires the ledger view permission', () => {
    expect(requiredKey(InventoryController.prototype, 'movement')).toBe('inventory.ledger.view');
    expect(byKey.get('inventory.ledger.view')?.group).toBe('report');
  });

  it('INV-MV03 TC6 the movement list requires the ledger view permission', () => {
    expect(requiredKey(InventoryController.prototype, 'movements')).toBe('inventory.ledger.view');
  });

  it('INV-T28 TC1 each movement route uses its own type permission key', () => {
    const used = new Set<string>();
    for (const { method, typeKey } of movementRoutes) {
      const type = coreMovementTypes.find((candidate) => candidate.key === typeKey);
      if (type === undefined) {
        throw new Error(`missing movement type ${typeKey}`);
      }
      expect(requiredKey(MovementController.prototype, method)).toBe(type.permissionKey);
      expect(used.has(type.permissionKey)).toBe(false);
      used.add(type.permissionKey);
    }
    expect(used.size).toBe(movementRoutes.length);
  });

  it.each([
    ['setTrackingDimensions', 'inventory.tracking-policy.save'],
    ['recordAttributes', 'inventory.attribute.save'],
    ['pack', 'inventory.pack.save'],
    ['unpack', 'inventory.unpack.save'],
    ['putAwayUnits', 'inventory.put-away.save'],
    ['transferUnits', 'inventory.transfer.save'],
    ['issueUnitsToProduction', 'inventory.issue-production.save'],
    ['returnUnitsFromProduction', 'inventory.return-production.save'],
    ['nest', 'inventory.handling-unit.save'],
  ] as const)('INV-M2-T22 TC4 %s requires %s, a transaction permission', (method, key) => {
    expect(requiredKey(HandlingUnitController.prototype, method)).toBe(key);
    expect(byKey.get(key)?.group).toBe('transaction');
  });

  it('FGD-T19 TC6 shipping whole units requires the ship permission, a transaction permission', () => {
    expect(requiredKey(HandlingUnitController.prototype, 'shipUnits')).toBe('inventory.ship.save');
    expect(byKey.get('inventory.ship.save')?.group).toBe('transaction');
  });

  it('#1764 holding and releasing whole units requires the status change permission', () => {
    expect(requiredKey(HandlingUnitController.prototype, 'changeUnitStatus')).toBe(
      'inventory.status-change.save',
    );
    expect(byKey.get('inventory.status-change.save')?.group).toBe('transaction');
  });

  it("INV-M2-T22 TC4 binds inventory's WriteErrorFilter on the handling-unit controller", () => {
    // Without it nothing maps the refusal, and the client gets a 500.
    const filters: unknown[] =
      Reflect.getMetadata('__exceptionFilters__', HandlingUnitController) ?? [];
    expect(filters.some((filter) => filter instanceof WriteErrorFilter)).toBe(true);
  });

  it('#933 TC16 the places with no zone are read behind the place rule view permission', () => {
    expect(requiredKey(InventoryController.prototype, 'placesWithoutZone')).toBe(
      'inventory.place-rule.view',
    );
  });

  it.each([
    ['placeRules', 'inventory.place-rule.view', 'transaction'],
    ['placeZones', 'inventory.place-rule.view', 'transaction'],
    ['savePlaceRule', 'inventory.place-rule.save', 'transaction'],
    ['putAwaySuggestions', 'inventory.stock.view', 'report'],
    ['holdReasons', 'inventory.stock.view', 'report'],
    ['nearlyFullPlaces', 'inventory.stock.view', 'report'],
  ] as const)('#931 TC1 %s requires %s, a %s permission', (method, key, group) => {
    expect(requiredKey(InventoryController.prototype, method)).toBe(key);
    expect(byKey.get(key)?.group).toBe(group);
  });

  it('#1478 TC6 gives no route to the movements of a source document', () => {
    const apiFolder = join(__dirname, '../api');
    const routeFiles = readdirSync(apiFolder).filter((file) => file.endsWith('.controller.ts'));

    expect(routeFiles).toContain('movement.controller.ts');
    for (const file of routeFiles) {
      expect(readFileSync(join(apiFolder, file), 'utf8')).not.toContain('readDocumentMovements');
    }
  });

  it('#1936 TC1 gives no route to the movements of a document in full', () => {
    const apiFolder = join(__dirname, '../api');
    const routeFiles = readdirSync(apiFolder).filter((file) => file.endsWith('.controller.ts'));

    expect(routeFiles).toContain('movement.controller.ts');
    for (const file of routeFiles) {
      expect(readFileSync(join(apiFolder, file), 'utf8')).not.toContain(
        'describeDocumentMovements',
      );
    }
  });
});
