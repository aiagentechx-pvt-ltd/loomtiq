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
  const canSave = allows(menu, 'shipping.dispatch.save');
  return (
    <DispatchBoard
      api={api}
      cancelApi={canSave ? api : undefined}
      onNew={canSave ? () => void navigate('/shipping/dispatches/new') : undefined}
      onOpen={(dispatchId) =>
        void navigate(`/shipping/dispatches/${encodeURIComponent(dispatchId)}`)
      }
    />
  );
}
