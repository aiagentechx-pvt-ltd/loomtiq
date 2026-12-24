import { PermissionCatalogue, permissionKey } from '@loomtiq/auth';
import type { TestDatabase } from '@loomtiq/testing';
import type { InventoryDeps } from '../../api/deps';
import { AllocationController } from '../../api/allocation.controller';
import { HandlingUnitController } from '../../api/handling-unit.controller';
import { InventoryController } from '../../api/inventory.controller';
import { MaterialRequestController } from '../../api/material-request.controller';
import { MeasuresController } from '../../api/measures.controller';
import { MovementController } from '../../api/movement.controller';
import { StockCountController } from '../../api/stock-count.controller';
import type { InventoryRequest } from '../../api/request';
import { permissions } from '../../domain/permissions';
import { clerk, ports } from './inventory-fixtures';
import { stockReadPorts } from './stock-read-fixture';

const catalogue = new PermissionCatalogue();
catalogue.register(permissions);

const inventoryHttpKeys = new Set(permissions.map(permissionKey));

function inventoryHttpDeps(
  database: TestDatabase,
  extra: Partial<InventoryDeps> = {},
): InventoryDeps {
  return {
    db: database.app,
    catalogue,
    resolver: database.resolver,
    ports: { ...ports, ...stockReadPorts() },
    ...extra,
  };
}

export function inventoryHttpController(
  database: TestDatabase,
  extra: Partial<InventoryDeps> = {},
): InventoryController {
  return new InventoryController(inventoryHttpDeps(database, extra));
}

export function inventoryMovementController(
  database: TestDatabase,
  extra: Partial<InventoryDeps> = {},
): MovementController {
  return new MovementController(inventoryHttpDeps(database, extra));
}

export function handlingUnitController(
  database: TestDatabase,
  extra: Partial<InventoryDeps> = {},
): HandlingUnitController {
  return new HandlingUnitController(inventoryHttpDeps(database, extra));
}

export function materialRequestController(
  database: TestDatabase,
  extra: Partial<InventoryDeps> = {},
): MaterialRequestController {
  return new MaterialRequestController(inventoryHttpDeps(database, extra));
}

export function allocationController(
  database: TestDatabase,
  extra: Partial<InventoryDeps> = {},
): AllocationController {
  return new AllocationController(inventoryHttpDeps(database, extra));
}

export function measuresController(
  database: TestDatabase,
  extra: Partial<InventoryDeps> = {},
): MeasuresController {
  return new MeasuresController(inventoryHttpDeps(database, extra));
}

export function stockCountController(
  database: TestDatabase,
  extra: Partial<InventoryDeps> = {},
): StockCountController {
  return new StockCountController(inventoryHttpDeps(database, extra));
}

/** Fake Nest request for controller tests: principal with an optional active branch. */
export function inventoryHttpRequest(activeBranchId: string | null): InventoryRequest {
  const user = clerk();
  return {
    accessPrincipal: {
      loginId: user.email,
      permissions: inventoryHttpKeys,
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      activeBranchId,
    },
  };
}

/** Principal with an explicit permission set (HTTP guard or write checks). */
export function inventoryHttpRequestWithPermissions(
  activeBranchId: string,
  permissions: ReadonlySet<string>,
): InventoryRequest {
  const user = clerk();
  return {
    accessPrincipal: {
      loginId: user.email,
      permissions,
      auth: { tenantId: user.tenantId, userId: user.id, assignment: user.assignment },
      activeBranchId,
    },
  };
}
