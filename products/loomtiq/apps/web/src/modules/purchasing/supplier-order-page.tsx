import { Navigate, useNavigate, useParams } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { SupplierOrderScreen } from '@loomtiq/purchasing/ui';
import { supplierPortalPaths, useSupplierPortal } from './use-supplier-portal';

/** Route chunk: one confirmed order of the signed-in supplier. */
export default function SupplierOrderPage() {
  const portal = useSupplierPortal();
  const navigate = useNavigate();
  const purchaseOrderId = (useParams()['*'] ?? '').split('/').find((part) => part !== '');
  if (!portal) {
    return <AccessDenied code="AUTH-005" />;
  }
  if (!purchaseOrderId) {
    return <Navigate to={supplierPortalPaths.home} replace />;
  }
  return (
    <SupplierOrderScreen
      api={portal.api}
      purchaseOrderId={purchaseOrderId}
      branchNames={portal.branchNames}
      homeHref={supplierPortalPaths.home}
      onBack={() => void navigate(supplierPortalPaths.home)}
    />
  );
}
