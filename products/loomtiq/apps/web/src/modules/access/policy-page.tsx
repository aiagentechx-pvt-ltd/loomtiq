import { useEffect, useMemo, useState } from 'react';
import { useBlocker } from 'react-router';
import { PolicyScreen, createHttpPolicyApi } from '@loomtiq/access/ui';
import { PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { useSession } from '../../session/session';

const CRUMBS: Crumb[] = [
  { labelKey: 'nav.administration' },
  { labelKey: 'nav.administration.security' },
];

/** Route chunk for the sign-in and session policy ("Security settings"). */
export default function PolicyPage() {
  const session = useSession();
  const t = useMessages();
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
    <PageFrame
      crumbs={CRUMBS}
      titleKey="nav.administration.security"
      subtitle={t('access.policy.subtitle')}
      icon="shield"
    >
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
    </PageFrame>
  );
}
