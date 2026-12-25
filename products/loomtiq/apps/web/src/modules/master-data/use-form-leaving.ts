import { useEffect, useRef } from 'react';
import { useBlocker, type Blocker } from 'react-router';
import type { BranchFormProps } from '@loomtiq/org/ui';
import { useSession } from '../../session/session';

type LeavingProps = Required<
  Pick<BranchFormProps, 'onDirtyChange' | 'leaving' | 'onLeavingStay' | 'onLeavingLeave'>
>;
type OpenQuestion = Extract<Blocker, { state: 'blocked' }>;

/** Asks before the user leaves unsaved changes of the page's one form, by any link in the app. */
export function useFormLeaving(isFormOpen: boolean): LeavingProps {
  const { setDirty: setSessionDirty } = useSession();
  // The ref answers a navigation that starts before the next render, such as the one after a save.
  const isUnsaved = useRef(false);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isUnsaved.current && currentLocation.pathname !== nextLocation.pathname,
  );
  const answerQuestion = useAnswerOnce(blocker);

  // After Discard on a conflict, BranchForm can report its changes once more while it closes.
  // Without this, the list would ask about them.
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
    onDirtyChange: (isDirty) => {
      isUnsaved.current = isDirty;
      setSessionDirty(isDirty);
    },
    leaving: blocker.state === 'blocked',
    onLeavingStay: () => {
      answerQuestion((question) => {
        question.reset();
      });
    },
    onLeavingLeave: () => {
      answerQuestion((question) => {
        question.proceed();
      });
    },
  };
}

/**
 * Answers the open question, once. A save can end after the user has answered, and both the page
 * and the form answer when it does; the router throws on a second answer.
 */
function useAnswerOnce(blocker: Blocker) {
  const latest = useRef(blocker);
  latest.current = blocker;
  const answered = useRef<Blocker | null>(null);
  return (answer: (question: OpenQuestion) => void) => {
    const question = latest.current;
    if (question.state === 'blocked' && question !== answered.current) {
      answered.current = question;
      answer(question);
    }
  };
}
