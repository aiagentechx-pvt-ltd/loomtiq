import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { httpInventoryReadApi, StorekeeperHome } from '@loomtiq/inventory/ui';
import { useSession } from '../../session/session';
import { allowsScreen } from '../registry';

/** Route chunk. The storekeeper home loads with this page, not with the shell entry. */
export default function HomePage() {
  const session = useSession();
  const navigate = useNavigate();
  const [api] = useState(() => httpInventoryReadApi());
  const menu = session.menu;
  if (!menu || !allowsScreen(menu, 'inventory.stock.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <StorekeeperHome
      api={api}
      personName={menu.user.displayName ?? menu.user.loginId}
      onOpenState={(stateKey) => {
        void navigate(`/inventory/stock?state=${encodeURIComponent(stateKey)}`);
      }}
    />
  );
}
