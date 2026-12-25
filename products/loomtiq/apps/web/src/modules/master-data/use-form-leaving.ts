import { useEffect, useRef } from 'react';
import { useBlocker } from 'react-router';
import { useSession } from '../../session/session';

/** Asks before the user leaves unsaved changes of the page's one form, by any link in the app. */
export function useFormLeaving(isFormOpen: boolean) {
  const { setDirty: setSessionDirty } = useSession();
  // The ref answers a navigation that starts before the next render, such as the one after a save.
  const isUnsaved = useRef(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isUnsaved.current && currentLocation.pathname !== nextLocation.pathname,
  );

  // A form reports no last time when it closes, so the page forgets its changes here.
  useEffect(() => {
    if (!isFormOpen) {
      isUnsaved.current = false;
      setSessionDirty(false);
    }
  }, [isFormOpen, setSessionDirty]);

  useEffect(
    () => () => {
      setSessionDirty(false);
    },
    [setSessionDirty],
  );

  return {
    onDirtyChange: (isDirty: boolean) => {
      isUnsaved.current = isDirty;
      setSessionDirty(isDirty);
    },
    leaving: blocker.state === 'blocked',
    onLeavingStay: () => blocker.reset?.(),
    onLeavingLeave: () => blocker.proceed?.(),
  };
}
