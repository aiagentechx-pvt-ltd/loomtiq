import { useState } from 'react';
import { useNavigate } from 'react-router';
import { httpStockCountApi, StockCountList } from '@loomtiq/inventory/ui';
import { AccessDenied } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';
import { placeFinder } from './place-finder';

const findCountablePlaces = placeFinder('storage,staging,quality');

/** Route chunk. The stock counts list loads with this page, not with the shell entry. */
export default function StockCountsPage() {
  const menu = useSession().menu;
  const navigate = useNavigate();
  const [api] = useState(() => httpStockCountApi());
  if (!menu || !allowsScreen(menu, 'inventory.stock-count.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <StockCountList
      api={api}
      canOpen={allows(menu, 'inventory.stock-count.save')}
      findPlaces={findCountablePlaces}
      onOpenCount={(stockCountId) => {
        void navigate(`/inventory/count/${encodeURIComponent(stockCountId)}`);
      }}
    />
  );
}
