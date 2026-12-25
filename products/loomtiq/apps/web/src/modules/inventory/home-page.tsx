import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { ScanReference } from '@loomtiq/contracts';
import { AccessDenied } from '@loomtiq/ui/shell';
import {
  httpInventoryReadApi,
  httpMaterialRequestApi,
  httpStockCountApi,
  StorekeeperHome,
} from '@loomtiq/inventory/ui';
import type { MenuResponse } from '../../session/menu';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

/** The stock page on what was scanned: a place by its filter, anything else by its code. */
function stockPathOf(reference: ScanReference): string {
  const params =
    reference.kind === 'location'
      ? new URLSearchParams({ location: reference.locationId, place: reference.path })
      : new URLSearchParams({
          search: reference.kind === 'variant' ? reference.item.code : reference.code,
        });
  return `/inventory/stock?${params.toString()}`;
}

/** The pages the home leads to; a page the person may not open has no opener. */
function openersFor(menu: MenuResponse, open: (path: string) => void) {
  const canPutAway = allowsScreen(menu, 'inventory.put-away.save');
  const canSeeRequests = allows(menu, 'inventory.material-request.view');
  const canSeeCounts = allows(menu, 'inventory.stock-count.view');
  const canIssue = allows(menu, 'inventory.issue-production.save');
  return {
    onOpenState: (stateKey: string) =>
      open(`/inventory/stock?state=${encodeURIComponent(stateKey)}`),
    onOpenScanned: (reference: ScanReference) => open(stockPathOf(reference)),
    onOpenStock: () => open('/inventory/stock'),
    onOpenPutAway: canPutAway ? () => open('/inventory/put-away') : undefined,
    onOpenAllocation: canSeeRequests ? () => open('/inventory/allocation') : undefined,
    onStartPick: canIssue
      ? (materialRequestId: string) =>
          open(`/inventory/issue/${encodeURIComponent(materialRequestId)}`)
      : undefined,
    onOpenCounts: canSeeCounts ? () => open('/inventory/counts') : undefined,
    onOpenCount: canSeeCounts
      ? (stockCountId: string) => open(`/inventory/count/${encodeURIComponent(stockCountId)}`)
      : undefined,
  };
}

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
  // The reads need the exact view action the server checks; any action on the screen is not enough.
  return (
    <StorekeeperHome
      api={api}
      personName={menu.user.displayName ?? menu.user.loginId}
      requests={allows(menu, 'inventory.material-request.view') ? requestApi : undefined}
      counts={allows(menu, 'inventory.stock-count.view') ? countApi : undefined}
      {...openersFor(menu, (path) => void navigate(path))}
    />
  );
}
