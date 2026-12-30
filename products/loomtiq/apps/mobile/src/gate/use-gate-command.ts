import { useState } from 'react';
import { wordsNotice, type Notice } from '../commands/send-failure';
import { useKeptSend, type SendTarget } from '../production/use-kept-send';

/**
 * One command of the gate for one pass, sent once per intent (rule 11). `onJudged` runs when the
 * server answered either way, so the screen reads the pass again. `isOpen` is false once the vehicle
 * went through: a send with no answer then needs no second press, so nothing asks for one.
 */
export function useGateCommand<Command, Work, Result>(
  target: SendTarget<Command, Work, Result>,
  { keptUnder, isOpen, onJudged }: { keptUnder: string; isOpen: boolean; onJudged: () => void },
) {
  const [notice, setNotice] = useState<Notice | undefined>(() =>
    target.kept.has(keptUnder) ? wordsNotice(target.words.unknown) : undefined,
  );
  const [isSaved, setIsSaved] = useState(false);
  const { sending, unanswered, send } = useKeptSend(target, {
    keptUnder,
    onSaved: () => {
      setIsSaved(true);
      onJudged();
    },
    onRefused: onJudged,
    setNotice,
  });
  const resend = unanswered !== undefined;
  return {
    notice: resend && !isOpen ? undefined : notice,
    setNotice,
    sending,
    /** An earlier send has no answer: a press sends it again as it was. */
    resend,
    isLocked: sending || resend,
    /** Saved: its button must not come back, also when the pass cannot be read again. */
    isSaved,
    send,
  };
}
