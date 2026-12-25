import { useEffect, useRef } from 'react';
import { useBlocker, type Blocker } from 'react-router';
import type { BranchFormProps } from '@loomtiq/org/ui';
import { useSession } from '../../session/session';

type LeavingProps = Required<
  Pick<BranchFormProps, 'onDirtyChange' | 'leaving' | 'onLeavingStay' | 'onLeavingLeave'>
>;
type OpenQuestion = Extract<Blocker, { state: 'blocked' }>;

/** Asks before the user leaves unsaved changes of the page's one form, by any link in the app. */
export function useFormLeaving(isFormOpen: boolean): {
  form: LeavingProps;
  /** Opens the saved record, or goes on to the page that the open question is about. */
  leaveAfterSave: (openRecord: () => void) => void;
} {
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

  const leaving = blocker.state === 'blocked';
  function leavePage() {
    answerQuestion((question) => {
      question.proceed();
    });
  }
  return {
    form: {
      onDirtyChange: (isDirty) => {
        isUnsaved.current = isDirty;
        setSessionDirty(isDirty);
      },
      leaving,
      onLeavingStay: () => {
        answerQuestion((question) => {
          question.reset();
        });
      },
      onLeavingLeave: leavePage,
    },
    // The question can be open: it was answered with Save, or a link was pressed during the save.
    leaveAfterSave: leaving
      ? leavePage
      : (openRecord) => {
          openRecord();
        },
  };
}

/**
 * Answers the open question, once. When a save ends, the page answers in `leaveAfterSave`, and then
 * the form calls `onLeavingLeave`. The user may also have answered while the save ran. The router
 * throws on a second answer.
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
