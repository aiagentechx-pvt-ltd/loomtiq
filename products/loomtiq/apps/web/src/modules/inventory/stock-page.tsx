import { useState } from 'react';
import { AccessDenied } from '@loomtiq/ui/shell';
import { httpInventoryReadApi, StockExplorer } from '@loomtiq/inventory/ui';
import { useSession } from '../../session/session';
import { allowsScreen } from '../registry';

/** Route chunk. The stock explorer loads with this page, not with the shell entry. */
export default function StockPage() {
  const session = useSession();
  const [api] = useState(() => httpInventoryReadApi());
  const menu = session.menu;
  if (!menu || !allowsScreen(menu, 'inventory.stock.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <StockExplorer api={api} />;
}
