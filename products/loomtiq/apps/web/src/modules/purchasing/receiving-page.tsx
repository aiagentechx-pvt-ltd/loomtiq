import { useEffect, useState } from 'react';
import { Navigate, useNavigate, useParams, useSearchParams } from 'react-router';
import { inventoryReadLimits } from '@loomtiq/contracts';
import { InlineAlert, Stack } from '@loomtiq/ui/form';
import { AccessDenied, translate } from '@loomtiq/ui/shell';
import { listLocations } from '@loomtiq/inventory/ui';
import {
  httpDocumentHistoryApi,
  httpPurchasingApi,
  httpSupplierClaimsApi,
  ReceivingScreen,
  type ReceivingScreenProps,
} from '@loomtiq/purchasing/ui';
import type { MenuResponse } from '../../session/menu';
import { useSession } from '../../session/session';
import { usePostingState } from '../integration/posting-state';
import { allows, allowsScreen } from '../registry';
import { ConfirmedNextSteps } from './confirmed-next-steps';
import { receivingReasonOptions } from './receiving-reasons';

type ReceivingView = NonNullable<ReceivingScreenProps['view']>;
type LocationChoice = { id: string; code: string };

function useReceivingLocations() {
  const [locations, setLocations] = useState<readonly LocationChoice[]>([]);
  const [defaultLocationId, setDefaultLocationId] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void listLocations(fetch, { type: 'quality', pageSize: inventoryReadLimits.pageSizeMax })
      .then((list) => {
        if (cancelled) {
          return;
        }
        setLocations(list.rows.map((row) => ({ id: row.id, code: row.code })));
        setDefaultLocationId(list.rows[0]?.id ?? null);
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setLocations([]);
          setDefaultLocationId(null);
          setReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return { locations, defaultLocationId, ready };
}

const reviewStepParam = 'step';
const reviewStepValue = 'review';

/** The review is a page of its own in the URL, so a link or a reload opens it. */
function useReviewStepParam() {
  const [searchParams, setSearchParams] = useSearchParams();
  const view: ReceivingView =
    searchParams.get(reviewStepParam) === reviewStepValue ? 'review' : 'work';

  const changeView = (next: ReceivingView) => {
    const nextParams = new URLSearchParams(searchParams);
    if (next === 'review') {
      nextParams.set(reviewStepParam, reviewStepValue);
    } else {
      nextParams.delete(reviewStepParam);
    }
    // Leaving the review replaces its entry, so browser Back never lands on a review that
    // falls back to the receiving page again (and cannot trap the user).
    setSearchParams(nextParams, { replace: next === 'work' });
  };
  return { view, changeView };
}

/** These are the exact rights the work needs; any other right on the screen is not enough. */
function PermittedNextSteps({ menu }: { menu: MenuResponse }) {
  return (
    <ConfirmedNextSteps
      canViewWorklist={allows(menu, 'quality.request.view')}
      canPutAway={allows(menu, 'inventory.put-away.save')}
    />
  );
}

/** Route chunk. Receiving loads with this page, not with the shell entry. */
export default function ReceivingPage() {
  const session = useSession();
  const navigate = useNavigate();
  const params = useParams();
  const [searchParams] = useSearchParams();
  const [api] = useState(() => httpPurchasingApi());
  const [historyApi] = useState(() => httpDocumentHistoryApi());
  const [claimsApi] = useState(() => httpSupplierClaimsApi());
  const [confirmedExpectedReceiptId, setConfirmedExpectedReceiptId] = useState<string | null>(null);
  const { locations, defaultLocationId, ready } = useReceivingLocations();
  const menu = session.menu;
  const { postings } = usePostingState(menu);
  const expectedReceiptId = (params['*'] ?? '').split('/').find((part) => part !== '');
  const { view, changeView } = useReviewStepParam();

  if (!menu || !allowsScreen(menu, 'purchasing.goods-receipt.save')) {
    return <AccessDenied code="AUTH-005" />;
  }
  // The menu link carries no receipt; the user picks one from the inbound list.
  if (!expectedReceiptId) {
    return <Navigate to="/purchasing/inbound" replace />;
  }
  if (!ready) {
    return <p>{translate('shell.loading')}</p>;
  }
  if (defaultLocationId === null) {
    return (
      <InlineAlert tone="warning" title={translate('purchasing.receiving.noQuarantineLocation')} />
    );
  }

  return (
    <Stack>
      <ReceivingScreen
        api={api}
        expectedReceiptId={expectedReceiptId}
        claimsApi={allows(menu, 'purchasing.goods-receipt.view') ? claimsApi : undefined}
        historyApi={historyApi}
        historyGoodsReceiptId={searchParams.get('goodsReceipt') ?? undefined}
        defaultLocationId={defaultLocationId}
        locations={locations}
        reasonOptions={receivingReasonOptions}
        canApprove={allows(menu, 'purchasing.goods-receipt.approve')}
        postings={postings}
        view={view}
        onViewChange={changeView}
        onPrintLabels={
          allowsScreen(menu, 'purchasing.expected-receipt.view')
            ? () => {
                void navigate(`/purchasing/labels/${encodeURIComponent(expectedReceiptId)}`);
              }
            : undefined
        }
        onConfirmed={() => {
          setConfirmedExpectedReceiptId(expectedReceiptId);
        }}
      />
      {confirmedExpectedReceiptId === expectedReceiptId ? <PermittedNextSteps menu={menu} /> : null}
    </Stack>
  );
}
