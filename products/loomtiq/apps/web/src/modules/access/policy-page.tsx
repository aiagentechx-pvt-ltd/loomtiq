import { useEffect, useMemo, useState } from 'react';
import { useBlocker } from 'react-router';
import { PolicyScreen, createHttpPolicyApi } from '@loomtiq/access/ui';
import { useSession } from '../../session/session';

/** Route chunk for the sign-in and session policy ("Security settings"). */
export default function PolicyPage() {
  const session = useSession();
  const setSessionDirty = session.setDirty;
  const [dirty, setDirty] = useState(false);
  const api = useMemo(() => createHttpPolicyApi(), []);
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

  return (
    <PolicyScreen
      api={api}
      grants={session.menu?.menus ?? []}
      showHeader={false}
      onDirtyChange={setDirty}
      leaving={blocker.state === 'blocked'}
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
