import { useMemo, type ReactNode } from 'react';
import type { UserData } from '@loomtiq/contracts';
import { BadgePinPanel, createHttpBadgePinApi, type BadgePinApi } from '@loomtiq/access/ui';
import type { ActionGrant } from '@loomtiq/ui/form';
import { useSession } from '../../session/session';
import { AccessAdminPage } from './access-admin-page';

/** The panel shows to a person who may issue a floor badge or a PIN. */
export function mayIssueFloorSecrets(grants: readonly ActionGrant[]): boolean {
  return grants.some(
    (grant) =>
      grant.module === 'access' &&
      (grant.menu === 'badges' || grant.menu === 'pins') &&
      grant.actions.includes('save'),
  );
}

/** What the user drawer shows under an existing person: their floor badge and PIN, when allowed. */
export function floorPanelFor(
  grants: readonly ActionGrant[],
  api: BadgePinApi,
):
  | ((person: Pick<UserData, 'id' | 'displayName' | 'active' | 'userKind'>) => ReactNode)
  | undefined {
  if (!mayIssueFloorSecrets(grants)) {
    return undefined;
  }
  return (person) => (
    <BadgePinPanel
      key={person.id}
      api={api}
      userId={person.id}
      personName={person.displayName}
      active={person.active}
      userKind={person.userKind}
      grants={grants}
    />
  );
}

/** Route chunk. The list, AG Grid, and the form load with this page, not with the shell entry. */
export default function UsersPage() {
  const session = useSession();
  const api = useMemo(() => createHttpBadgePinApi(), []);
  return (
    <AccessAdminPage kind="users" personExtra={floorPanelFor(session.menu?.menus ?? [], api)} />
  );
}
