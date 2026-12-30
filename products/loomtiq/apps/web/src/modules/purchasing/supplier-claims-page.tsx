import { useCallback, useState } from 'react';
import { useLoaded } from '@loomtiq/ui/form';
import { AccessDenied } from '@loomtiq/ui/shell';
import {
  httpPurchasingApi,
  httpSupplierClaimsApi,
  SupplierClaimList,
} from '@loomtiq/purchasing/ui';
import { useSession } from '../../session/session';
import { allows } from '../registry';
import { receivingReasonOptions } from './receiving-reasons';

/** The reasons for closing a rest with those of the receiving page. A reason that cannot be read shows as its code. */
function useClaimReasons(canReadRestReasons: boolean) {
  const [api] = useState(() => httpPurchasingApi());
  const readRestReasons = useCallback(
    async () =>
      canReadRestReasons
        ? api.restClosureReasons().then(
            ({ rows }) => rows,
            () => [],
          )
        : [],
    [api, canReadRestReasons],
  );
  const restReasons = useLoaded(readRestReasons);
  return [...receivingReasonOptions, ...(restReasons.kind === 'ready' ? restReasons.value : [])];
}

/** Route chunk. The supplier claims load with this page, not with the shell entry. */
export default function SupplierClaimsPage() {
  const { menu } = useSession();
  const [api] = useState(() => httpSupplierClaimsApi());
  const reasons = useClaimReasons(allows(menu, 'purchasing.goods-receipt.save'));
  if (!allows(menu, 'purchasing.goods-receipt.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <SupplierClaimList
      api={api}
      reasons={reasons}
      canApprove={allows(menu, 'purchasing.goods-receipt.approve')}
    />
  );
}
