import { useState } from 'react';
import { useParams } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { DispositionScreen, httpQualityApi } from '@loomtiq/quality/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

/** Route chunk. Disposition loads with this page, not with the shell entry. */
export default function DispositionPage() {
  const session = useSession();
  const params = useParams();
  const [api] = useState(() => httpQualityApi());
  const menu = session.menu;
  const requestId = (params['*'] ?? '').split('/').find((part) => part !== '');
  if (!menu || !allowsScreen(menu, 'quality.disposition.save')) {
    return <AccessDenied code="AUTH-005" />;
  }
  if (!requestId) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <DispositionScreen
      api={api}
      requestId={requestId}
      canDecide={allows(menu, 'quality.disposition.save')}
      onDecided={() => undefined}
    />
  );
}