import { useEffect } from 'react';
import { useBlocker } from 'react-router';
import { UnsavedChangesGuard } from '@loomtiq/ui/form';
import { LayoutScreen } from '@loomtiq/ui/layout-screen';
import { translate, useLayoutDraft } from '@loomtiq/ui/shell';
import { useSession } from '../session/session';

/** Route chunk. The screen loads with this page, not with the shell entry. */
export default function LayoutScreenPage() {
  const { dirty, save, discard } = useLayoutDraft();
  const { setDirty: setSessionDirty } = useSession();
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      dirty && currentLocation.pathname !== nextLocation.pathname,
  );

  // The session turns this into the scope switcher's guard and the browser's unload prompt.
  useEffect(() => {
    setSessionDirty(dirty);
  }, [dirty, setSessionDirty]);

  // Leaving by any other way, such as signing out, must not keep a draft nobody can see.
  useEffect(() => {
    return () => {
      setSessionDirty(false);
      discard();
    };
  }, [discard, setSessionDirty]);

  return (
    <>
      <LayoutScreen />
      <UnsavedChangesGuard
        open={blocker.state === 'blocked'}
        record={translate('shell.layout.title')}
        onStay={() => {
          if (blocker.state === 'blocked') {
            blocker.reset();
          }
        }}
        onDiscard={() => {
          discard();
          if (blocker.state === 'blocked') {
            blocker.proceed();
          }
        }}
        onSave={() => {
          save();
          if (blocker.state === 'blocked') {
            blocker.proceed();
          }
        }}
      />
    </>
  );
}
