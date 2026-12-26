import { useNavigate } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { SupplierHomeScreen } from '@loomtiq/purchasing/ui';
import { branchName } from '../../shell/scope-view';
import { supplierPortalPaths, useSupplierPortal } from './use-supplier-portal';

/** Route chunk: the supplier's portal home. */
export default function SupplierHomePage() {
  const portal = useSupplierPortal();
  const navigate = useNavigate();
  if (!portal) {
    return <AccessDenied code="AUTH-005" />;
  }
  const { menu } = portal;
  return (
    <SupplierHomeScreen
      api={portal.api}
      branchName={menu.activeBranchId ? branchName(menu, menu.activeBranchId) : ''}
      branchNames={portal.branchNames}
      onNewPackingList={() => void navigate(supplierPortalPaths.packingList)}
      onOpenOrder={(id) => void navigate(supplierPortalPaths.order(id))}
      onOpenGatePass={(id) => void navigate(supplierPortalPaths.gatePass(id))}
    />
  );
}
