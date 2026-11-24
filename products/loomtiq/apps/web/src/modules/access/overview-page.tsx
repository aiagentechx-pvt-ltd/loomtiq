import { useMemo } from 'react';
import { useNavigate } from 'react-router';
import { Button, translate } from '@loomtiq/ui/shell';
import {
  AdminOverview,
  accessScreenActions,
  createHttpAdminApi,
  createHttpPlanApi,
  createHttpPolicyApi,
  type OverviewTarget,
} from '@loomtiq/access/ui';
import { useSession } from '../../session/session';
import { PageActions } from '../../shell/layout';

const TARGET: Record<OverviewTarget, string> = {
  users: '/administration/users',
  roles: '/administration/roles',
  security: '/administration/security',
  plan: '/administration/plan',
};

/** Route chunk for the Administration landing page. It only reads what the other screens read. */
export default function OverviewPage() {
  const session = useSession();
  const navigate = useNavigate();
  const grants = session.menu?.menus ?? [];
  const admin = useMemo(() => createHttpAdminApi(), []);
  const plan = useMemo(() => createHttpPlanApi(), []);
  const policy = useMemo(() => createHttpPolicyApi(), []);
  const canCreateUser = accessScreenActions(grants, 'users').create;
  return (
    <>
      {canCreateUser ? (
        <PageActions>
          <Button
            primary
            onClick={() => {
              void navigate('/administration/users?edit=new');
            }}
          >
            {translate('page.primary', { entity: translate('list.entity.user') })}
          </Button>
        </PageActions>
      ) : null}
      <AdminOverview
        admin={admin}
        plan={plan}
        policy={policy}
        grants={grants}
        onOpen={(target) => {
          void navigate(TARGET[target]);
        }}
      />
    </>
  );
}
