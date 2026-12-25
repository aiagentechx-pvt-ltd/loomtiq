import 'reflect-metadata';
import { permissionKey } from '@loomtiq/auth';
import { WriteError } from '@loomtiq/write';
import type { InventoryDeps } from '../api/deps';
import { HandlingUnitController } from '../api/handling-unit.controller';
import { MaterialRequestController } from '../api/material-request.controller';
import { MovementController } from '../api/movement.controller';
import type { InventoryRequest } from '../api/request';
import { permissions } from '../domain/permissions';
import { MATERIAL_REQUEST_DOCUMENT_TYPE } from '../domain/reserved-document-type';
import { PRODUCTION_ORDER_DOCUMENT_TYPE } from '../index';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const REACHED_COMMAND = 'The route handed the body to its command.';

/**
 * Resolving the scope is the first thing a route does for its command, so reaching it means the body
 * passed. The cast is for the database and the ports, which no route reaches here.
 */
const deps = {
  resolver: { resolve: () => Promise.reject(new Error(REACHED_COMMAND)) },
} as unknown as InventoryDeps;

const request: InventoryRequest = {
  accessPrincipal: {
    loginId: 'clerk',
    permissions: new Set(permissions.map(permissionKey)),
    auth: { tenantId: id, userId: id, assignment: { level: 'corporate' } },
    activeBranchId: id,
  },
};

type Route = (request: InventoryRequest, body: unknown) => Promise<unknown>;

const movements = new MovementController(deps);
const units = new HandlingUnitController(deps);
const requests = new MaterialRequestController(deps);

const productionReport: [string, Route] = [
  'production report',
  movements.productionReport.bind(movements),
];
const otherSourceDocumentRoutes: [string, Route][] = [
  ['receipt', movements.receiveStock.bind(movements)],
  ['issue to production', movements.issueToProduction.bind(movements)],
  ['return from production', movements.returnFromProduction.bind(movements)],
  ['ship', movements.ship.bind(movements)],
  ['issue of units to production', units.issueUnitsToProduction.bind(units)],
  ['return of units from production', units.returnUnitsFromProduction.bind(units)],
  ['ship of units', units.shipUnits.bind(units)],
];
const raise: Route = requests.raise.bind(requests);

const productionOrder = { type: PRODUCTION_ORDER_DOCUMENT_TYPE, id, code: 'PO-1' };

async function refusalOf(route: Route, body: unknown): Promise<unknown> {
  try {
    await route(request, body);
  } catch (error) {
    return error instanceof WriteError ? error.toBody().fields : error;
  }
  throw new Error('The route answered, although its command cannot run here.');
}

const refusedAt = (field: string) => [
  { field, message: 'source_document_not_allowed (production_order)' },
];

describe('a public route names no production order', () => {
  it('#1480 TC1 refuses a production report against a production order', async () => {
    const [, route] = productionReport;
    expect(await refusalOf(route, { sourceDocument: productionOrder })).toEqual(
      refusedAt('sourceDocument'),
    );
  });

  it.each(otherSourceDocumentRoutes)(
    '#1480 TC2 refuses a %s against a production order',
    async (_name, route) => {
      expect(await refusalOf(route, { sourceDocument: productionOrder })).toEqual(
        refusedAt('sourceDocument'),
      );
    },
  );

  it('#1480 TC3 refuses a material request raised for a production order', async () => {
    expect(await refusalOf(raise, { forDocument: productionOrder })).toEqual(
      refusedAt('forDocument'),
    );
  });

  const reached = new Error(REACHED_COMMAND);
  const job = { type: 'job', id, code: 'J-1' };

  it.each([productionReport, ...otherSourceDocumentRoutes])(
    '#1480 TC4 #1642 TC4 lets a %s against another document through to its command',
    async (_name, route) => {
      expect(await refusalOf(route, { sourceDocument: job })).toEqual(reached);
    },
  );

  it.each([productionReport, ...otherSourceDocumentRoutes])(
    '#1480 TC4 #1642 TC4 lets a %s against no document through to its command',
    async (_name, route) => {
      expect(await refusalOf(route, { sourceDocument: null })).toEqual(reached);
      expect(await refusalOf(route, {})).toEqual(reached);
    },
  );

  it.each([
    ['another document', job],
    ['no document', null],
  ])(
    '#1480 TC4 lets a material request for %s through to its command',
    async (_name, forDocument) => {
      expect(await refusalOf(raise, { forDocument })).toEqual(reached);
    },
  );
});

describe('a public issue to production names no material request', () => {
  const materialRequest = { type: MATERIAL_REQUEST_DOCUMENT_TYPE, id, code: 'MR-1' };

  it.each<[string, Route]>([
    ['#1642 TC1 refuses an issue of loose stock', movements.issueToProduction.bind(movements)],
    ['#1642 TC2 refuses an issue of whole units', units.issueUnitsToProduction.bind(units)],
  ])('%s before its command runs, so nothing is posted', async (_name, route) => {
    expect(await refusalOf(route, { sourceDocument: materialRequest })).toEqual([
      { field: 'sourceDocument', message: 'source_document_not_allowed (material_request)' },
    ]);
  });
});
