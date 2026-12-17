import { useState } from 'react';
import { httpSupplierPortalApi, type SupplierPortalApi } from '@loomtiq/purchasing/ui';
import type { MenuResponse } from '../../session/menu';
import { useSession } from '../../session/session';
import { supplierHomePath } from '../../shell/party-frame';
import { allowsScreen } from '../registry';
import { supplierPortalPermission } from '../supplier-routes';

export const supplierPortalPaths = {
  home: supplierHomePath,
  packingList: '/purchasing/supplier/packing-list',
  gatePass: (expectedReceiptId: string) =>
    `/purchasing/supplier/gate-pass/${encodeURIComponent(expectedReceiptId)}`,
};

interface SupplierPortal {
  api: SupplierPortalApi;
  menu: MenuResponse;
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
  return { api, menu, supplier };
}
