import { useState } from 'react';
import { httpSupplierPortalApi, type SupplierPortalApi } from '@loomtiq/purchasing/ui';
import type { MenuResponse } from '../../session/menu';
import { useSession } from '../../session/session';
import { supplierHomePath } from '../../shell/party-frame';
import { branchName } from '../../shell/scope-view';
import { allowsScreen } from '../registry';
import { supplierPortalPermission } from '../supplier-routes';

export const supplierPortalPaths = {
  home: supplierHomePath,
  order: (purchaseOrderId: string) =>
    `/purchasing/supplier/orders/${encodeURIComponent(purchaseOrderId)}`,
  packingList: '/purchasing/supplier/packing-list',
  gatePass: (expectedReceiptId: string) =>
    `/purchasing/supplier/gate-pass/${encodeURIComponent(expectedReceiptId)}`,
};

interface SupplierPortal {
  api: SupplierPortalApi;
  menu: MenuResponse;
  /** Names of the user's branches by id. */
  branchNames: Readonly<Record<string, string>>;
  supplier: { id: string; code: string; name: string };
}

/** The portal client and the signed-in supplier; null for anyone who may not open the portal. */
export function useSupplierPortal(): SupplierPortal | null {
  const { menu } = useSession();
  const [api] = useState(() => httpSupplierPortalApi());
  const supplier = menu?.user.party;
  if (!menu || !supplier || !allowsScreen(menu, supplierPortalPermission)) {
    return null;
  }
  const branchNames = Object.fromEntries(menu.branches.map((id) => [id, branchName(menu, id)]));
  return { api, menu, branchNames, supplier };
}
