import { useState } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { httpIntegrationApi, SetupScreen } from '@loomtiq/integration/ui';
import { useSession } from '../../session/session';
import { allows } from '../registry';
import {
  connectRefusal,
  HUB_ADDRESS,
  mappingAddress,
  NEW_CONNECTION,
  setupAddress,
} from './connector-addresses';

/** Route chunk. `new` sets up a connection; any other text is the id of a saved one. */
export default function SetupPage() {
  const { menu } = useSession();
  const navigate = useNavigate();
  const { '*': connectionId } = useParams();
  const [api] = useState(() => httpIntegrationApi());
  if (!connectionId) {
    return <Navigate to={HUB_ADDRESS} replace />;
  }
  const isNew = connectionId === NEW_CONNECTION;
  const refusal = isNew ? connectRefusal(menu) : null;
  if (refusal !== null) {
    return <AccessDenied code={refusal} />;
  }
  return (
    <SetupScreen
      api={api}
      connectionId={isNew ? null : connectionId}
      canSave={allows(menu, 'integration.connection.save')}
      // Replaced, so that Back does not return to an empty form.
      onCreated={(createdId) => void navigate(setupAddress(createdId), { replace: true })}
      onOpenMapping={
        allows(menu, 'integration.mapping.view')
          ? (openedId) => void navigate(mappingAddress(openedId))
          : undefined
      }
    />
  );
}
