import { useEffect, useMemo, useState } from 'react';
import { useBlocker, useSearchParams } from 'react-router';
import { Button, translate } from '@loomtiq/ui/shell';
import {
  RoleScreen,
  UserScreen,
  accessScreenActions,
  createHttpAdminApi,
  type UserScreenProps,
} from '@loomtiq/access/ui';
import { useSession } from '../../session/session';
import { PageActions } from '../../shell/layout';

/** Shared route shell for the user and role screens. */
export function AccessAdminPage({
  kind,
  personExtra,
}: {
  kind: 'users' | 'roles';
  /** Shown in the user drawer under an existing person. */
  personExtra?: UserScreenProps['personExtra'];
}) {
  const session = useSession();
  const setSessionDirty = session.setDirty;
  const [params, setParams] = useSearchParams();
  const edit = params.get('edit');
  const [dirty, setDirty] = useState(false);
  const grants = session.menu?.menus ?? [];
  const actions = accessScreenActions(grants, kind);
  const api = useMemo(() => createHttpAdminApi(), []);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && currentLocation.pathname !== nextLocation.pathname,
  );

  useEffect(() => {
    setSessionDirty(dirty);
  }, [dirty, setSessionDirty]);

  useEffect(() => {
    return () => {
      setSessionDirty(false);
    };
  }, [setSessionDirty]);

  function setEdit(next: string | null) {
    const following = new URLSearchParams(params);
    if (next) {
      following.set('edit', next);
    } else {
      following.delete('edit');
    }
    setParams(following);
  }

  const screenProps = {
    api,
    grants,
    edit,
    showHeader: false,
    onEdit: setEdit,
    onDirtyChange: setDirty,
    leaving: blocker.state === 'blocked',
    onLeavingStay: () => {
      if (blocker.state === 'blocked') {
        blocker.reset();
      }
    },
    onLeavingLeave: () => {
      if (blocker.state === 'blocked') {
        blocker.proceed();
      }
    },
  };

  return (
    <>
      {kind === 'users' && actions.create ? (
        <PageActions>
          <Button
            primary
            onClick={() => {
              setEdit('new');
            }}
          >
            {translate('page.primary', {
              entity: translate(kind === 'users' ? 'list.entity.user' : 'list.entity.role'),
            })}
          </Button>
        </PageActions>
      ) : null}
      {kind === 'users' ? (
        <UserScreen {...screenProps} personExtra={personExtra} />
      ) : (
        <RoleScreen {...screenProps} />
      )}
    </>
  );
}
