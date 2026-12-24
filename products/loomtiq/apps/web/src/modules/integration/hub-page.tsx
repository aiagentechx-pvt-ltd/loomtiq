import { useState } from 'react';
import { useNavigate } from 'react-router';
import { httpIntegrationApi, HubScreen } from '@loomtiq/integration/ui';
import { useSession } from '../../session/session';
import { allows } from '../registry';
import { connectRefusal, NEW_CONNECTION, runsAddress, setupAddress } from './connector-addresses';

/** Route chunk. The connector hub loads with this page, not with the shell entry. */
export default function HubPage() {
  const { menu } = useSession();
  const navigate = useNavigate();
  const [api] = useState(() => httpIntegrationApi());
  const canOpenSetup = allows(menu, 'integration.connection.view');
  return (
    <HubScreen
      api={api}
      onConnect={
        canOpenSetup && connectRefusal(menu) === null
          ? () => void navigate(setupAddress(NEW_CONNECTION))
          : undefined
      }
      onOpenSettings={
        canOpenSetup ? (connectionId) => void navigate(setupAddress(connectionId)) : undefined
      }
      onOpenErrors={(connectionId) => void navigate(runsAddress(connectionId))}
    />
  );
}
