import { useState } from 'react';
import { Navigate, useParams } from 'react-router';
import { httpIntegrationApi, MappingScreen } from '@loomtiq/integration/ui';
import { useSession } from '../../session/session';
import { allows } from '../registry';
import { HUB_ADDRESS } from './connector-addresses';
import { useUnits } from './use-units';

/** Route chunk. The unit mapping of the connection in the address. */
export default function MappingPage() {
  const { menu } = useSession();
  const { '*': connectionId } = useParams();
  const [api] = useState(() => httpIntegrationApi());
  const unitList = useUnits();
  if (!connectionId) {
    return <Navigate to={HUB_ADDRESS} replace />;
  }
  return (
    <MappingScreen
      api={api}
      connectionId={connectionId}
      canSave={allows(menu, 'integration.mapping.save')}
      {...unitList}
    />
  );
}
