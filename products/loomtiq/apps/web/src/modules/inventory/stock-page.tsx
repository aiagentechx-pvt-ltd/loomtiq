import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router';
import { httpLabellingApi } from '@loomtiq/labelling/ui';
import { AccessDenied } from '@loomtiq/ui/shell';
import { httpInventoryReadApi, StockExplorer } from '@loomtiq/inventory/ui';
import { useSession } from '../../session/session';
import { stockLabelPrintAction } from '../labelling/label-print-action';
import { readReprintReasons } from '../labelling/reprint-reasons-api';
import { allowsScreen } from '../registry';

/** The place in the address. Without its path the filter shows the id until stock there names it. */
function locationIn(params: URLSearchParams) {
  const id = params.get('locationId');
  return id === null ? undefined : { id, name: params.get('locationPath') ?? id };
}

/** Route chunk. The stock explorer loads with this page, not with the shell entry. */
export default function StockPage() {
  const session = useSession();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [api] = useState(() => httpInventoryReadApi());
  const [labelling] = useState(() => httpLabellingApi());
  const menu = session.menu;
  if (!menu || !allowsScreen(menu, 'inventory.stock.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <StockExplorer
      api={api}
      initialStateKey={params.get('state') ?? undefined}
      initialSearch={params.get('search') ?? undefined}
      initialLocation={locationIn(params)}
      printAction={stockLabelPrintAction(menu, {
        api: labelling,
        readReasons: readReprintReasons,
      })}
      onOpenAllocation={
        allowsScreen(menu, 'inventory.material-request.view')
          ? () => {
              void navigate('/inventory/allocation');
            }
          : undefined
      }
    />
  );
}
