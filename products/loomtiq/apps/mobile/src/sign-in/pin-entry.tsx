import { useEffect, useRef, useState } from 'react';
import type { MessageKey } from '@loomtiq/i18n';
import { MessageText, PinPad } from '@loomtiq/mobile-ui';
import { useAnnouncement } from '../language/use-announcement';
import type { PinProblem } from './pin-problem';

const MILLISECONDS_PER_SECOND = 1000;

/** The tries on one PIN step: one call at a time, and none while the service asks to wait. */
export function usePinTries() {
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<PinProblem>();
  const [resting, setResting] = useState(false);
  /** Counts the entries: each one gets an empty pad, also after the same problem twice. */
  const [entry, setEntry] = useState(0);
  // A ref, not `sending`: a second PIN can be complete before the step is drawn again.
  const inFlight = useRef(false);

  useEffect(() => {
    if (problem?.waitSeconds === undefined) {
      return undefined;
    }
    setResting(true);
    const timer = setTimeout(
      () => setResting(false),
      problem.waitSeconds * MILLISECONDS_PER_SECOND,
    );
    return () => {
      clearTimeout(timer);
      setResting(false);
    };
  }, [problem]);

  const startEntry = (nextProblem?: PinProblem) => {
    setProblem(nextProblem);
    setEntry((count) => count + 1);
  };

  /** Runs `send` and starts a new entry with the problem it gives back, if any. */
  const send = async (sendPin: () => Promise<PinProblem | undefined>) => {
    if (inFlight.current) {
      return;
    }
    inFlight.current = true;
    setSending(true);
    const found = await sendPin();
    inFlight.current = false;
    setSending(false);
    if (found !== undefined) {
      startEntry(found);
    }
  };

  return { sending, resting, problemKey: problem?.messageKey, entry, startEntry, send };
}

export interface PinEntryProps {
  hintKey?: MessageKey;
  length: number;
  tries: Pick<ReturnType<typeof usePinTries>, 'sending' | 'resting' | 'problemKey'>;
  onComplete: (pin: string) => void;
}

/** One empty pad with its problem, spoken as it appears. Give it a new `key` for each entry. */
export function PinEntry({ hintKey, length, tries, onComplete }: PinEntryProps) {
  const { sending, resting, problemKey } = tries;
  useAnnouncement(sending ? 'shell.signIn.signingIn' : problemKey);
  return (
    <>
      {hintKey !== undefined && <MessageText messageKey={hintKey} />}
      <PinPad
        length={length}
        onComplete={onComplete}
        disabled={sending || resting}
        errorKey={problemKey}
      />
      {sending && <MessageText messageKey="shell.signIn.signingIn" />}
    </>
  );
}
