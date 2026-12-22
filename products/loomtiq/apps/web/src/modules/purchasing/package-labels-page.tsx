import { useState } from 'react';
import { Navigate, useParams } from 'react-router';
import { httpLabellingApi } from '@loomtiq/labelling/ui';
import { AccessDenied } from '@loomtiq/ui/shell';
import { httpPurchasingApi, PackageLabelSheet } from '@loomtiq/purchasing/ui';
import { useSession } from '../../session/session';
import { packageLabelPrintAction } from '../labelling/label-print-action';
import { readReprintReasons } from '../labelling/reprint-reasons-api';
import { allowsScreen } from '../registry';

/** Route chunk. Package labels load with this page, not with the shell entry. */
export default function PackageLabelsPage() {
  const session = useSession();
  const params = useParams();
  const [api] = useState(() => httpPurchasingApi());
  const [labelling] = useState(() => httpLabellingApi());
  const menu = session.menu;
  const expectedReceiptId = (params['*'] ?? '').split('/').find((part) => part !== '');

  if (!menu || !allowsScreen(menu, 'purchasing.expected-receipt.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  // The menu link carries no receipt; the user picks one from the inbound list.
  if (!expectedReceiptId) {
    return <Navigate to="/purchasing/inbound" replace />;
  }

  return (
    <PackageLabelSheet
      api={api}
      expectedReceiptId={expectedReceiptId}
      printAction={packageLabelPrintAction(menu, {
        api: labelling,
        readReasons: readReprintReasons,
      })}
    />
  );
}
