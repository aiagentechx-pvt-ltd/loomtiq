import { useState } from 'react';
import { AccessDenied } from '@loomtiq/ui/shell';
import { httpInspectionApi, StandardsScreen } from '@loomtiq/quality/ui';
import { useSession } from '../../session/session';
import { allows, allowsScreen } from '../registry';

/** Route chunk for the standards of the pack. */
export default function StandardsPage() {
  const { menu } = useSession();
  const [api] = useState(() => httpInspectionApi());
  if (!menu || !allowsScreen(menu, 'quality.inspection.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  const canReadLimits = allows(menu, 'quality.standard-limit.view');
  return (
    <StandardsScreen
      api={canReadLimits ? api : { setup: () => api.setup() }}
      limitsChangePath={canReadLimits ? '/quality/point-limits' : undefined}
    />
  );
}
