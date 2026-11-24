import { useEffect, useState } from 'react';
import { useBlocker } from 'react-router';
import { AccessDenied } from '@loomtiq/ui/shell';
import { httpOrganisationApi, OrganisationScreen } from '@loomtiq/org/ui';
import { useSession } from '../../session/session';
import { PageActions } from '../../shell/layout';

/** Route chunk. The form loads with this page, not with the shell entry. */
export default function OrganisationPage() {
  const session = useSession();
  const setSessionDirty = session.setDirty;
  const [api] = useState(() => httpOrganisationApi());
  const [dirty, setDirty] = useState(false);
  const menu = session.menu;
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

  if (!menu || menu.assignment?.level !== 'corporate') {
    return <AccessDenied code="AUTH-005" />;
  }

  const blocked = blocker.state === 'blocked';

  return (
    <OrganisationScreen
      api={api}
      grants={menu.menus}
      ActionsSlot={PageActions}
      onDirtyChange={setDirty}
      onSaved={(record) => {
        session.setOrganisationName(record.name);
      }}
      leaving={blocked}
      onLeavingStay={() => {
        if (blocker.state === 'blocked') {
          blocker.reset();
        }
      }}
      onLeavingLeave={() => {
        if (blocker.state === 'blocked') {
          blocker.proceed();
        }
      }}
    />
  );
}
