import { useState } from 'react';
import { httpIntegrationApi, ReconcileScreen } from '@loomtiq/integration/ui';
import { useSession } from '../../session/session';
import { allows } from '../registry';

/** Route chunk. The stock check loads with this page, not with the shell entry. */
export default function ReconcilePage() {
  const { menu } = useSession();
  const [api] = useState(() => httpIntegrationApi());
  return <ReconcileScreen api={api} canAct={allows(menu, 'integration.reconciliation.save')} />;
}
