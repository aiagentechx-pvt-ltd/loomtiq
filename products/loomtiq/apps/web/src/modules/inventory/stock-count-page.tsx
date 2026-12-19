import { useCallback, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useLoaded } from '@loomtiq/ui/form';
import { AccessDenied, PageFrame, type Crumb } from '@loomtiq/ui/shell';
import { httpStockCountApi, StockCountScreen, type StockCountApi } from '@loomtiq/inventory/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

const COUNTS_HREF = '/inventory/counts';

/** The count number, once it has loaded; a long id never shows. */
function useCountNumber(api: StockCountApi, stockCountId: string): string | null {
  const load = useCallback(
    async () => (await api.sheet(stockCountId))?.number ?? null,
    [api, stockCountId],
  );
  const state = useLoaded(load);
  return state.kind === 'ready' ? state.value : null;
}

function crumbsFor(countNumber: string | null): Crumb[] {
  return [
    { labelKey: 'nav.inventory' },
    { labelKey: 'nav.inventory.counts', href: COUNTS_HREF },
    ...(countNumber === null ? [] : [{ label: countNumber }]),
  ];
}

function CountFrame({
  stockCountId,
  canRecord,
  canReview,
  canCancel,
}: {
  stockCountId: string;
  canRecord: boolean;
  canReview: boolean;
  canCancel: boolean;
}) {
  const navigate = useNavigate();
  const [api] = useState(() => httpStockCountApi());
  const countNumber = useCountNumber(api, stockCountId);
  return (
    <PageFrame
      crumbs={crumbsFor(countNumber)}
      onCrumb={(href) => void navigate(href)}
      titleKey="nav.inventory.count"
    >
      <StockCountScreen
        api={api}
        stockCountId={stockCountId}
        canRecord={canRecord}
        canReview={canReview}
        canCancel={canCancel}
        listHref={COUNTS_HREF}
        movementHref={(movementId) => `/inventory/movement/${encodeURIComponent(movementId)}`}
      />
    </PageFrame>
  );
}

/** Route chunk. The stock count screen loads with this page, not with the shell entry. */
export default function StockCountPage() {
  const menu = useSession().menu;
  const params = useParams();
  const stockCountId = (params['*'] ?? '').split('/').find((part) => part !== '');
  if (!menu || !allowsScreen(menu, 'inventory.stock-count.view') || !stockCountId) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <CountFrame
      stockCountId={stockCountId}
      canRecord={allows(menu, 'inventory.stock-count.edit')}
      canReview={allows(menu, 'inventory.stock-count.approve')}
      canCancel={allows(menu, 'inventory.stock-count.cancel')}
    />
  );
}
