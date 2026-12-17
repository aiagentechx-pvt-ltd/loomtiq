import { permissionKey } from '@loomtiq/auth';
import {
  expectedReceiptEdit,
  expectedReceiptSave,
  gatePassSave,
  supplierPortalSave,
  supplierPortalView,
} from './permissions';

/** The keys a supplier principal may reach; the host passes them to access's guard. */
export const supplierPortalRouteKeys: readonly string[] = [
  permissionKey(supplierPortalView),
  permissionKey(supplierPortalSave),
];

/** The keys a role may hold to be given to a supplier user; the host passes them to the invitation. */
export const supplierRoleKeys: readonly string[] = [
  ...supplierPortalRouteKeys,
  permissionKey(expectedReceiptSave),
  permissionKey(expectedReceiptEdit),
  permissionKey(gatePassSave),
];
