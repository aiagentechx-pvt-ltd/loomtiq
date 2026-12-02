import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { AccessDenied, Button, translate } from '@loomtiq/ui/shell';
import { listLocations } from '@loomtiq/inventory/ui';
import { httpPurchasingApi, ReceivingScreen } from '@loomtiq/purchasing/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';
import { receivingReasonOptions } from './receiving-reasons';

type LocationChoice = { id: string; code: string };

function useReceivingLocations() {
  const [locations, setLocations] = useState<readonly LocationChoice[]>([]);
  const [defaultLocationId, setDefaultLocationId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void listLocations()
      .then((list) => {
        if (cancelled) {
          return;
        }
        const usable = list.rows.filter(
          (row) => row.type === 'receiving' || row.type === 'storage',
        );
        setLocations(usable.map((row) => ({ id: row.id, code: row.code })));
        const firstReceiving = usable.find((row) => row.type === 'receiving');
        setDefaultLocationId(firstReceiving?.id ?? usable[0]?.id ?? null);
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setLocations([]);
          setDefaultLocationId(null);
          setReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { locations, defaultLocationId, ready };
}

/** Route chunk. Receiving loads with this page, not with the shell entry. */
export default function ReceivingPage() {
  const session = useSession();
  const navigate = useNavigate();
  const params = useParams();
  const [api] = useState(() => httpPurchasingApi());
  const [confirmed, setConfirmed] = useState(false);
  const { locations, defaultLocationId, ready } = useReceivingLocations();
  const menu = session.menu;
  const expectedReceiptId = (params['*'] ?? '').split('/').find((part) => part !== '');

  if (!menu || !allowsScreen(menu, 'purchasing.goods-receipt.save')) {
    return <AccessDenied code="AUTH-005" />;
  }
  // The menu link carries no receipt; the user picks one from the inbound list.
  if (!expectedReceiptId) {
    return <Navigate to="/purchasing/inbound" replace />;
  }
  if (!ready) {
    return <p>{translate('shell.loading')}</p>;
  }
  if (defaultLocationId === null) {
    return <AccessDenied code="AUTH-005" />;
  }

  return (
    <>
      <ReceivingScreen
        api={api}
        expectedReceiptId={expectedReceiptId}
        defaultLocationId={defaultLocationId}
        locations={locations}
        reasonOptions={receivingReasonOptions}
        canApprove={allows(menu, 'purchasing.goods-receipt.approve')}
        onConfirmed={() => {
          setConfirmed(true);
        }}
      />
      {confirmed ? (
        <Button onClick={() => void navigate('/purchasing/inbound')}>
          {translate('nav.purchasing.inbound')}
        </Button>
      ) : null}
    </>
  );
}
