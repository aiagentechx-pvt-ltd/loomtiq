import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import {
  httpInspectionApi,
  httpSamplingNumbersApi,
  httpStandardLimitsReads,
  StandardsScreen,
} from '@loomtiq/quality/ui';
import type { MenuResponse } from '../../session/menu';
import { useSession } from '../../session/session';
import { allows, assignmentAllows, routeAllowed, webRoutes } from '../registry';

const LIMITS_PATH = 'quality/point-limits';

/** The limits are read for the whole tenant, so only a person who may open their page can read them. */
function canReadLimits(menu: MenuResponse): boolean {
  const limitsRoute = webRoutes.find((route) => route.path === LIMITS_PATH);
  return (
    limitsRoute !== undefined &&
    routeAllowed(menu, limitsRoute) &&
    assignmentAllows(limitsRoute, menu.assignment?.level) &&
    allows(menu, 'quality.standard-limit.view')
  );
}

/** One set of numbers holds for the whole tenant, so the server shows it only to a person assigned to all of it. */
function canReadSamplingNumbers(menu: MenuResponse): boolean {
  return menu.assignment?.level === 'corporate' && allows(menu, 'quality.sampling-plan.view');
}

/** Route chunk for the standards of the pack. */
export default function StandardsPage() {
  const { menu } = useSession();
  const navigate = useNavigate();
  const [api] = useState(() => httpInspectionApi());
  const [limitsReads] = useState(() => httpStandardLimitsReads());
  const [samplingNumbers] = useState(() => httpSamplingNumbersApi());
  if (!menu || !allows(menu, 'quality.inspection.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  const readsLimits = canReadLimits(menu);
  const changesLimits = readsLimits && allows(menu, 'quality.standard-limit.edit');
  return (
    <StandardsScreen
      api={api}
      limitsReads={readsLimits ? limitsReads : undefined}
      onChangeLimits={changesLimits ? () => void navigate(`/${LIMITS_PATH}`) : undefined}
      samplingNumbers={canReadSamplingNumbers(menu) ? samplingNumbers : undefined}
      canEditSamplingNumbers={allows(menu, 'quality.sampling-plan.edit')}
    />
  );
}
