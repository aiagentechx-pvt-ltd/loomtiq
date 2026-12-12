import { useCallback, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useLoaded } from '@loomtiq/ui/form';
import { AccessDenied, PageFrame, type Crumb } from '@loomtiq/ui/shell';
import {
  httpMaterialRequestApi,
  IssueScreen,
  type MaterialRequestApi,
} from '@loomtiq/inventory/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

const BOARD_HREF = '/inventory/allocation';
const STOCK_HREF = '/inventory/stock';

/** The request number, once it has loaded; a long id never shows. */
function useRequestNumber(api: MaterialRequestApi, materialRequestId: string): string | null {
  const load = useCallback(
    async () => (await api.request(materialRequestId))?.number ?? null,
    [api, materialRequestId],
  );
  const state = useLoaded(load);
  return state.kind === 'ready' ? state.value : null;
}

function crumbsFor(requestNumber: string | null): Crumb[] {
  return [
    { labelKey: 'nav.inventory' },
    { labelKey: 'nav.inventory.allocation', href: BOARD_HREF },
    ...(requestNumber === null ? [] : [{ label: requestNumber }]),
  ];
}

function IssueFrame({
  materialRequestId,
  canIssue,
}: {
  materialRequestId: string;
  canIssue: boolean;
}) {
  const navigate = useNavigate();
  const [api] = useState(() => httpMaterialRequestApi());
  const requestNumber = useRequestNumber(api, materialRequestId);
  return (
    <PageFrame
      crumbs={crumbsFor(requestNumber)}
      onCrumb={(href) => void navigate(href)}
      titleKey="nav.inventory.issue"
    >
      <IssueScreen
        api={api}
        materialRequestId={materialRequestId}
        canIssue={canIssue}
        boardHref={BOARD_HREF}
        stockHref={STOCK_HREF}
      />
    </PageFrame>
  );
}

/** Route chunk. The issue screen loads with this page, not with the shell entry. */
export default function IssuePage() {
  const menu = useSession().menu;
  const params = useParams();
  const materialRequestId = (params['*'] ?? '').split('/').find((part) => part !== '');
  if (!menu || !allowsScreen(menu, 'inventory.issue-production.save') || !materialRequestId) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <IssueFrame
      materialRequestId={materialRequestId}
      canIssue={allows(menu, 'inventory.issue-production.save')}
    />
  );
}
