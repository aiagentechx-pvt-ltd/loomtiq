import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router';
import { httpStockCountApi, listLocations, StockCountList } from '@loomtiq/inventory/ui';
import { AccessDenied } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

const COUNTABLE_PLACE_TYPES = ['storage', 'staging', 'quality'] as const;

/** Route chunk. The stock counts list loads with this page, not with the shell entry. */
export default function StockCountsPage() {
  const menu = useSession().menu;
  const navigate = useNavigate();
  const [api] = useState(() => httpStockCountApi());
  const loadPlaces = useCallback(async () => {
    const lists = await Promise.all(
      COUNTABLE_PLACE_TYPES.map((type) => listLocations(fetch, { type })),
    );
    const byId = new Map<string, { value: string; label: string }>();
    for (const list of lists) {
      for (const row of list.rows) {
        if (!byId.has(row.id)) {
          byId.set(row.id, { value: row.id, label: row.code });
        }
      }
    }
    return [...byId.values()].sort((left, right) => left.label.localeCompare(right.label));
  }, []);
  if (!menu || !allowsScreen(menu, 'inventory.stock-count.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <StockCountList
      api={api}
      canOpen={allows(menu, 'inventory.stock-count.save')}
      loadPlaces={loadPlaces}
      onOpenCount={(stockCountId) => {
        void navigate(`/inventory/count/${encodeURIComponent(stockCountId)}`);
      }}
    />
  );
}
