import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { DispatchBoard, httpShippingApi } from '@loomtiq/shipping/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

/** Route chunk. The dispatch board loads with this page, not with the shell entry. */
export default function DispatchesPage() {
  const menu = useSession().menu;
  const navigate = useNavigate();
  const [api] = useState(() => httpShippingApi());

  if (!menu || !allowsScreen(menu, 'shipping.dispatch.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <DispatchBoard
      api={api}
      cancelApi={allows(menu, 'shipping.dispatch.save') ? api : undefined}
      onNew={() => void navigate('/shipping/dispatches/new')}
      onOpen={(dispatchId) =>
        void navigate(`/shipping/dispatches/${encodeURIComponent(dispatchId)}`)
      }
    />
  );
}
