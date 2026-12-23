import { useEffect, useRef, useState } from 'react';
import type { MessageKey } from '@loomtiq/i18n';
import { MessageText, PinPad } from '@loomtiq/mobile-ui';
import { useAnnouncement } from '../language/use-announcement';
import type { PinProblem } from './pin-problem';

const MILLISECONDS_PER_SECOND = 1000;

/** Until when the service refuses more tries. It is kept above the PIN steps, so leaving one does not end it. */
export interface PadWait {
  /** Epoch milliseconds; 0 when there is nothing to wait for. */
  waitEndsAt: number;
  setWaitEndsAt: (instant: number) => void;
}

/** True while the wait runs; it turns false by itself. */
function useMustWait(waitEndsAt: number): boolean {
  const [mustWait, setMustWait] = useState(waitEndsAt > Date.now());
  useEffect(() => {
    const waitMilliseconds = waitEndsAt - Date.now();
    if (waitMilliseconds <= 0) {
      return undefined;
    }
    setMustWait(true);
    const timer = setTimeout(() => setMustWait(false), waitMilliseconds);
    return () => clearTimeout(timer);
  }, [waitEndsAt]);
  return mustWait;
}

/** The tries on one PIN step: one call at a time, and none while the service asks to wait. */
export function usePinTries({ waitEndsAt, setWaitEndsAt }: PadWait) {
  const mustWait = useMustWait(waitEndsAt);
  const [sending, setSending] = useState(false);
  const [problem, setProblem] = useState<PinProblem | undefined>(
    mustWait ? { messageKey: 'floor.pin.tryLater' } : undefined,
  );
  /** Counts the entries: each one gets an empty pad, also after the same problem twice. */
  const [entry, setEntry] = useState(0);
  // A ref, not `sending`: a second PIN can be complete before the step is drawn again.
  const inFlight = useRef(false);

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
    try {
      const found = await sendPin();
      if (found?.waitSeconds !== undefined) {
        setWaitEndsAt(Date.now() + found.waitSeconds * MILLISECONDS_PER_SECOND);
      }
      if (found !== undefined) {
        startEntry(found);
      }
    } finally {
      inFlight.current = false;
      setSending(false);
    }
  };

  return { sending, mustWait, problemKey: problem?.messageKey, entry, startEntry, send };
}

export interface PinEntryProps {
  hintKey?: MessageKey;
  length: number;
  tries: Pick<ReturnType<typeof usePinTries>, 'sending' | 'mustWait' | 'problemKey'>;
  onComplete: (pin: string) => void;
}

/** One empty pad with its problem, spoken as it appears. Give it a new `key` for each entry. */
export function PinEntry({ hintKey, length, tries, onComplete }: PinEntryProps) {
  const { sending, mustWait, problemKey } = tries;
  useAnnouncement(sending ? 'shell.signIn.signingIn' : problemKey);
  return (
    <>
      {hintKey !== undefined && <MessageText messageKey={hintKey} />}
      <PinPad
        length={length}
        onComplete={onComplete}
        disabled={sending || mustWait}
        errorKey={problemKey}
      />
      {sending && <MessageText messageKey="shell.signIn.signingIn" />}
    </>
  );
}
