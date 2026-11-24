import { useState } from 'react';
import { AccessDenied, useBranchClock } from '@loomtiq/ui/shell';
import { CostCentreScreen, httpCostCentreApi, todayPlainDate } from '@loomtiq/org/ui';
import { useSession } from '../../session/session';

/** Route chunk. The cost-centre screen loads with this page, not with the shell entry. */
export default function CostCentrePage() {
  const session = useSession();
  const { timeZone } = useBranchClock();
  const [api] = useState(() => httpCostCentreApi());
  const [today] = useState(() => todayPlainDate(timeZone));
  const menu = session.menu;
  if (!menu || menu.assignment?.level !== 'corporate') {
    return <AccessDenied code="AUTH-005" />;
  }
  const grants = (action: string) =>
    menu.menus.some(
      (grant) =>
        grant.module === 'master-data' &&
        grant.menu === 'cost-centre' &&
        grant.actions.includes(action),
    );
  return (
    <CostCentreScreen api={api} canSave={grants('save')} canEdit={grants('edit')} today={today} />
  );
}
