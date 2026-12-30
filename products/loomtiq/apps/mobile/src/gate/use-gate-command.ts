import { useState } from 'react';
import { wordsNotice, type Notice } from '../commands/send-failure';
import { useKeptSend, type SendTarget } from '../production/use-kept-send';

/**
 * One command of the gate for one pass, sent once per intent (rule 11). `onJudged` runs when the
 * server answered either way, so the screen reads the pass again.
 */
export function useGateCommand<Command, Work, Result>(
  target: SendTarget<Command, Work, Result>,
  keptUnder: string,
  onJudged: () => void,
) {
  const [notice, setNotice] = useState<Notice | undefined>(() =>
    target.kept.has(keptUnder) ? wordsNotice(target.words.unknown) : undefined,
  );
  const { sending, unanswered, send } = useKeptSend(target, {
    keptUnder,
    onSaved: onJudged,
    onRefused: onJudged,
    setNotice,
  });
  return {
    notice,
    setNotice,
    sending,
    /** An earlier send has no answer: a press sends it again as it was. */
    resend: unanswered !== undefined,
    isLocked: sending || unanswered !== undefined,
    send,
  };
}
