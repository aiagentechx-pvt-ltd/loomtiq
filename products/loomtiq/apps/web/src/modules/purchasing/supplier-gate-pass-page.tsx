import { Navigate, useParams } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { SupplierGatePassScreen } from '@loomtiq/purchasing/ui';
import { supplierPortalPaths, useSupplierPortal } from './use-supplier-portal';

/** Route chunk: a supplier's gate pass, which owns its frame so printing leaves only the sheet. */
export default function SupplierGatePassPage() {
  const portal = useSupplierPortal();
  const expectedReceiptId = (useParams()['*'] ?? '').split('/').find((part) => part !== '');
  if (!portal) {
    return <AccessDenied code="AUTH-005" />;
  }
  if (!expectedReceiptId) {
    return <Navigate to={supplierPortalPaths.home} replace />;
  }
  return (
    <SupplierGatePassScreen
      api={portal.api}
      expectedReceiptId={expectedReceiptId}
      homeHref={supplierPortalPaths.home}
    />
  );
}
