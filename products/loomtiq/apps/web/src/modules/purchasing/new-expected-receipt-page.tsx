import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { httpPurchasingApi, NewExpectedReceipt } from '@loomtiq/purchasing/ui';
import { useSession } from '../../session/session';
import { useWeightUnits } from '../weight-units';
import { canEnterExpectedReceipt } from './expected-receipt-access';

const INBOUND_PATH = '/purchasing/inbound';

/** Route chunk. The entry of a new expected receipt loads with this page, not with the shell entry. */
export default function NewExpectedReceiptPage() {
  const session = useSession();
  const navigate = useNavigate();
  const [api] = useState(() => httpPurchasingApi());
  const weightUnits = useWeightUnits();
  if (!canEnterExpectedReceipt(session.menu)) {
    return <AccessDenied code="AUTH-005" />;
  }
  const openBoard = () => void navigate(INBOUND_PATH);
  return (
    <NewExpectedReceipt
      api={api}
      weightUnits={weightUnits}
      onSaved={openBoard}
      onBack={openBoard}
    />
  );
}
