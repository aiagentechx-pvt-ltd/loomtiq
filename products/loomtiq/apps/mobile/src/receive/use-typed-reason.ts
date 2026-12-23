import { useState } from 'react';
import type { MessageKey } from '@loomtiq/i18n';

/** The pause reason a worker types after "Other". A blank one is not sent, and the field says why. */
export function useTypedReason(sendReason: (reason: string) => void) {
  const [text, setText] = useState<string>();
  const [errorKey, setErrorKey] = useState<MessageKey>();

  const write = (typed: string) => {
    setText(typed);
    setErrorKey(undefined);
  };
  const close = () => {
    setText(undefined);
    setErrorKey(undefined);
  };
  const send = () => {
    if (text === undefined || text.trim().length === 0) {
      setErrorKey('floor.receive.pauseReason.empty');
      return;
    }
    sendReason(text);
  };

  return {
    /** What is typed so far; nothing until "Other" opens the field. */
    text,
    errorKey,
    open: () => write(''),
    write,
    close,
    send,
  };
}
