import { useState } from 'react';
import { useParams } from 'react-router';
import type { DispositionResult } from '@loomtiq/contracts';
import { AccessDenied } from '@loomtiq/ui/shell';
import { DispositionScreen, httpInspectionApi, httpQualityApi } from '@loomtiq/quality/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';
import { AfterDecisionLinks } from './after-decision-links';

/** Route chunk. Disposition loads with this page, not with the shell entry. */
export default function DispositionPage() {
  const session = useSession();
  const params = useParams();
  const [api] = useState(() => httpQualityApi());
  const [inspectionApi] = useState(() => httpInspectionApi());
  const [decision, setDecision] = useState<{ requestId: string; result: DispositionResult } | null>(
    null,
  );
  const menu = session.menu;
  const requestId = (params['*'] ?? '').split('/').find((part) => part !== '');
  if (!menu || !allowsScreen(menu, 'quality.disposition.save')) {
    return <AccessDenied code="AUTH-005" />;
  }
  if (!requestId) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <>
      <DispositionScreen
        api={api}
        inspectionApi={inspectionApi}
        requestId={requestId}
        canDecide={allows(menu, 'quality.disposition.save')}
        onDecided={(result) => {
          setDecision({ requestId, result });
        }}
      />
      {decision?.requestId === requestId ? (
        <AfterDecisionLinks
          movementId={decision.result.movementId}
          canViewStock={allows(menu, 'inventory.stock.view')}
        />
      ) : null}
    </>
  );
}