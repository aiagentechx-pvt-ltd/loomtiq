import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { httpIntegrationApi, RunsScreen } from '@loomtiq/integration/ui';
import { useSession } from '../../session/session';
import { allows } from '../registry';
import { connectionParamOf } from './connector-addresses';

/** Route chunk. The error queue and the recent runs, of the connection in the address or of all. */
export default function RunsPage() {
  const { menu } = useSession();
  const [search] = useSearchParams();
  const [api] = useState(() => httpIntegrationApi());
  const connectionId = connectionParamOf(search);
  return (
    <RunsScreen
      // Another address starts afresh, so the menu link shows all connections again.
      key={connectionId}
      api={api}
      connectionId={connectionId}
      canAct={allows(menu, 'integration.delivery.save')}
    />
  );
}
