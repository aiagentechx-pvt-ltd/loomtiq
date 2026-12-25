import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import {
  httpInventoryReadApi,
  httpMaterialRequestApi,
  httpStockCountApi,
  StorekeeperHome,
} from '@loomtiq/inventory/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

/** Route chunk. The storekeeper home loads with this page, not with the shell entry. */
export default function HomePage() {
  const session = useSession();
  const navigate = useNavigate();
  const [api] = useState(() => httpInventoryReadApi());
  const [requestApi] = useState(() => httpMaterialRequestApi());
  const [countApi] = useState(() => httpStockCountApi());
  const menu = session.menu;
  if (!menu || !allowsScreen(menu, 'inventory.stock.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  const canPutAway = allowsScreen(menu, 'inventory.put-away.save');
  // The reads need the exact view action the server checks; any action on the screen is not enough.
  const canSeeRequests = allows(menu, 'inventory.material-request.view');
  const canIssue = allows(menu, 'inventory.issue-production.save');
  const canSeeCounts = allows(menu, 'inventory.stock-count.view');
  return (
    <StorekeeperHome
      api={api}
      personName={menu.user.displayName ?? menu.user.loginId}
      requests={canSeeRequests ? requestApi : undefined}
      counts={canSeeCounts ? countApi : undefined}
      onOpenState={(stateKey) => {
        void navigate(`/inventory/stock?state=${encodeURIComponent(stateKey)}`);
      }}
      onOpenStock={() => {
        void navigate('/inventory/stock');
      }}
      onOpenPutAway={
        canPutAway
          ? () => {
              void navigate('/inventory/put-away');
            }
          : undefined
      }
      onOpenAllocation={
        canSeeRequests
          ? () => {
              void navigate('/inventory/allocation');
            }
          : undefined
      }
      onStartPick={
        canIssue
          ? (materialRequestId) => {
              void navigate(`/inventory/issue/${encodeURIComponent(materialRequestId)}`);
            }
          : undefined
      }
      onOpenCounts={
        canSeeCounts
          ? () => {
              void navigate('/inventory/counts');
            }
          : undefined
      }
    />
  );
}
