import { demoRoles } from './seed-data';
import type { SeedRole } from './seed-roles';

/** What a role needs to release an order, which asks the store for its materials. */
const plannerKeys = [
  'production.order.view',
  'production.order.save',
  'production.order.approve',
  'production.recipe.view',
  'production.recipe.save',
  'inventory.material-request.save',
  'inventory.material-request.view',
  'inventory.stock.view',
];

/**
 * The second person of the plant: publishes what the planner wrote and accepts what the floor
 * weighed. Completing or cancelling an order closes its material request, and a reversal posts
 * stock back, so those need inventory's own keys.
 */
const managerKeys = [
  'production.order.view',
  'production.order.edit',
  'production.order.cancel',
  'production.recipe.view',
  'production.recipe.approve',
  'production.dispensing.approve',
  'inventory.material-request.cancel',
  'inventory.reversal.save',
  'inventory.stock.view',
  'inventory.ledger.view',
];

/** Dispenses, makes and fills. The stock postings inside those commands need inventory's own keys. */
const operatorKeys = [
  'production.order.view',
  'production.dispensing.save',
  'production.output.save',
  'inventory.production.save',
  'inventory.issue-production.save',
  'inventory.return-production.save',
  'inventory.transfer.save',
  'inventory.stock.view',
  'quality.request.save',
];

const productionRoles: readonly SeedRole[] = [
  { code: 'production-planner', name: 'Production planner', permissionKeys: plannerKeys },
  { code: 'production-manager', name: 'Production manager', permissionKeys: managerKeys },
  { code: 'batch-operator', name: 'Batch operator', permissionKeys: operatorKeys },
];

/** The roles that are the same in every plant. */
const SHARED_ROLES: ReadonlySet<string> = new Set([
  'receiving-clerk',
  'quality-inspector',
  'storekeeper',
  'store-in-charge',
  'gate-guard',
  'gate-supervisor',
  'dispatch-clerk',
]);

export const paintsRoles: readonly SeedRole[] = [
  ...demoRoles.filter(({ code }) => SHARED_ROLES.has(code)),
  ...productionRoles,
];

/** The people of the demo plant, one for each step. They are added on the Users screen. */
export const paintsUsers = [
  { code: 'PLAN-1', name: 'Demo planner', roleCode: 'production-planner' },
  { code: 'MGR-1', name: 'Demo production manager', roleCode: 'production-manager' },
  { code: 'OPR-1', name: 'Demo batch operator', roleCode: 'batch-operator' },
  { code: 'INSP-1', name: 'Demo quality inspector', roleCode: 'quality-inspector' },
  { code: 'STORE-1', name: 'Demo storekeeper', roleCode: 'storekeeper' },
  { code: 'STORE-2', name: 'Demo store in-charge', roleCode: 'store-in-charge' },
  { code: 'DISP-1', name: 'Demo dispatch clerk', roleCode: 'dispatch-clerk' },
] as const;
