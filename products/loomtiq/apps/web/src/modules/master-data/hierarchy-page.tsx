import { useState } from 'react';
import { useNavigate } from 'react-router';
import { AccessDenied, useBranchClock } from '@loomtiq/ui/shell';
import { HierarchyScreen, httpUnitApi, todayPlainDate } from '@loomtiq/org/ui';
import { useSession } from '../../session/session';

/** Route chunk. The tree loads with this page, not with the shell entry. */
export default function HierarchyPage() {
  const session = useSession();
  const navigate = useNavigate();
  const { timeZone } = useBranchClock();
  const [api] = useState(() => httpUnitApi());
  const [today] = useState(() => todayPlainDate(timeZone));
  const menu = session.menu;
  if (!menu || menu.assignment?.level !== 'corporate') {
    return <AccessDenied code="AUTH-005" />;
  }
  const grants = (action: string) =>
    menu.menus.some(
      (grant) =>
        grant.module === 'master-data' &&
        grant.menu === 'org-unit' &&
        grant.actions.includes(action),
    );
  const canCreateBranch = menu.menus.some(
    (grant) =>
      grant.module === 'master-data' && grant.menu === 'branch' && grant.actions.includes('save'),
  );
  return (
    <HierarchyScreen
      api={api}
      canSave={grants('save')}
      canEdit={grants('edit')}
      canCreateBranch={canCreateBranch}
      today={today}
      onOpenCostCentres={() => {
        void navigate('/administration/organisation/cost-centres');
      }}
    />
  );
}
