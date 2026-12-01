import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { httpQualityApi, InspectorWorklist } from '@loomtiq/quality/ui';
import { useSession } from '../../session/session';
import { allowsScreen } from '../registry';

/** Route chunk. The inspector worklist loads with this page, not with the shell entry. */
export default function WorklistPage() {
  const session = useSession();
  const navigate = useNavigate();
  const [api] = useState(() => httpQualityApi());
  const menu = session.menu;
  if (!menu || !allowsScreen(menu, 'quality.request.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <InspectorWorklist
      api={api}
      onOpenRequest={(row) => {
        void navigate(`/quality/requests/${encodeURIComponent(row.requestId)}`);
      }}
    />
  );
}
