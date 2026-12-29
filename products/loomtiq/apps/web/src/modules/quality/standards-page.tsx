import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { httpInspectionApi, httpStandardLimitsReads, StandardsScreen } from '@loomtiq/quality/ui';
import type { MenuResponse } from '../../session/menu';
import { useSession } from '../../session/session';
import { allows, assignmentAllows, routeAllowed, webRoutes } from '../registry';

const LIMITS_PATH = 'quality/point-limits';

/** The person may open the limits page and change what it shows. */
function canChangeLimits(menu: MenuResponse): boolean {
  const limitsRoute = webRoutes.find((route) => route.path === LIMITS_PATH);
  return (
    limitsRoute !== undefined &&
    routeAllowed(menu, limitsRoute) &&
    assignmentAllows(limitsRoute, menu.assignment?.level) &&
    allows(menu, 'quality.standard-limit.edit')
  );
}

/** Route chunk for the standards of the pack. */
export default function StandardsPage() {
  const { menu } = useSession();
  const navigate = useNavigate();
  const [api] = useState(() => httpInspectionApi());
  const [limitsReads] = useState(() => httpStandardLimitsReads());
  if (!menu || !allows(menu, 'quality.inspection.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <StandardsScreen
      api={api}
      limitsReads={allows(menu, 'quality.standard-limit.view') ? limitsReads : undefined}
      onChangeLimits={canChangeLimits(menu) ? () => void navigate(`/${LIMITS_PATH}`) : undefined}
    />
  );
}
