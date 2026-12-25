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

/** The stock page's address values for what was scanned: a place by its filter, anything else by its code. */
function stockParamsOf(reference: ScanReference): Record<string, string> {
  switch (reference.kind) {
    case 'location':
      return { locationId: reference.locationId, locationPath: reference.path };
    case 'variant':
      return { search: reference.item.code };
    case 'lot':
    case 'handling_unit':
      return { search: reference.code };
  }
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
    onOpenScanned: (reference: ScanReference) =>
      open(`/inventory/stock?${new URLSearchParams(stockParamsOf(reference)).toString()}`),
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
  return (
    <StorekeeperHome
      api={api}
      personName={menu.user.displayName ?? menu.user.loginId}
      // The reads need the exact view action the server checks; any action on the screen is not enough.
      requests={allows(menu, 'inventory.material-request.view') ? requestApi : undefined}
      counts={allows(menu, 'inventory.stock-count.view') ? countApi : undefined}
      {...openersFor(menu, (path) => void navigate(path))}
    />
  );
}
