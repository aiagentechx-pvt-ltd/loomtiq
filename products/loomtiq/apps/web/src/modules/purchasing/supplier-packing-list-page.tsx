import { useNavigate } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { SupplierPackingListScreen } from '@loomtiq/purchasing/ui';
import { supplierPortalPaths, useSupplierPortal } from './use-supplier-portal';

/** Route chunk: a supplier's new packing list. */
export default function SupplierPackingListPage() {
  const portal = useSupplierPortal();
  const navigate = useNavigate();
  if (!portal) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <SupplierPackingListScreen
      api={portal.api}
      supplier={portal.supplier}
      onOpenGatePass={(id) => void navigate(supplierPortalPaths.gatePass(id))}
      onCancel={() => void navigate(supplierPortalPaths.home)}
    />
  );
}
