import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { FourPointCaptureScreen } from '@loomtiq/fabric-inspection/ui';
import { httpInspectionApi } from '@loomtiq/quality/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

/** Route chunk. The capture screen loads with this page, not with the shell entry. */
export default function InspectionPage() {
  const session = useSession();
  const params = useParams();
  const navigate = useNavigate();
  const [api] = useState(() => httpInspectionApi());
  const menu = session.menu;
  const requestId = (params['*'] ?? '').split('/').find((part) => part !== '');
  if (!menu || !allowsScreen(menu, 'quality.inspection.save')) {
    return <AccessDenied code="AUTH-005" />;
  }
  if (!requestId) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <FourPointCaptureScreen
      api={api}
      requestId={requestId}
      canCapture={allows(menu, 'quality.inspection.save')}
      onFinished={() => {
        void navigate('/quality/worklist');
      }}
    />
  );
}
