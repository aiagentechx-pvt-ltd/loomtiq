import { useState } from 'react';
import { AccessDenied } from '@loomtiq/ui/shell';
import { httpPointLimitsApi, PointLimitsScreen } from '@loomtiq/fabric-inspection/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

/** Route chunk for the tenant's own point limits. */
export default function PointLimitsPage() {
  const { menu } = useSession();
  const [api] = useState(() => httpPointLimitsApi());
  if (!menu || !allowsScreen(menu, 'quality.standard-limit.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <PointLimitsScreen api={api} canEdit={allows(menu, 'quality.standard-limit.edit')} />;
}
