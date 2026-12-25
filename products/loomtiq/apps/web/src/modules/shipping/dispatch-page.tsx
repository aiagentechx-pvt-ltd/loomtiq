import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { AccessDenied, useBranchClock } from '@loomtiq/ui/shell';
import {
  DispatchForm,
  DispatchSheetView,
  httpShippingApi,
  type ShippingApi,
} from '@loomtiq/shipping/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';
import {
  findHandlingUnit,
  loadAvailableStock,
  loadDispatchPlaces,
  loadHandlingUnit,
  loadPickOrder,
} from './dispatch-reads';

const NEW_DISPATCH = 'new';

function NewDispatch({ api }: { api: ShippingApi }) {
  const navigate = useNavigate();
  const { timeZone } = useBranchClock();
  return (
    <DispatchForm
      api={api}
      timeZone={timeZone}
      loadPlaces={loadDispatchPlaces}
      loadStock={loadAvailableStock}
      loadOrderedStock={loadPickOrder}
      findUnit={findHandlingUnit}
      loadUnit={loadHandlingUnit}
      onCreated={(dispatchId) =>
        void navigate(`/shipping/dispatches/${encodeURIComponent(dispatchId)}`)
      }
    />
  );
}

/** Route chunk. `new` is the form; any other text is a dispatch id and shows its print sheet. */
export default function DispatchPage() {
  const menu = useSession().menu;
  const params = useParams();
  const [api] = useState(() => httpShippingApi());
  const dispatchId = (params['*'] ?? '').split('/').find((part) => part !== '');

  if (!menu || !allowsScreen(menu, 'shipping.dispatch.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  if (!dispatchId) {
    return <Navigate to="/shipping/dispatches" replace />;
  }
  if (dispatchId !== NEW_DISPATCH) {
    return <DispatchSheetView api={api} dispatchId={dispatchId} />;
  }
  if (!allows(menu, 'shipping.dispatch.save')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <NewDispatch api={api} />;
}
