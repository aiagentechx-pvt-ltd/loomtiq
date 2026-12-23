import { useState } from 'react';
import type { TextFieldError } from '@loomtiq/mobile-ui';

/** The pause reason a worker types after "Other". A blank one is not sent, and the field says why. */
export function useTypedReason(sendReason: (reason: string) => void) {
  const [text, setText] = useState<string>();
  const [error, setError] = useState<TextFieldError>();

  const write = (typed: string) => {
    setText(typed);
    setError(undefined);
  };
  const close = () => {
    setText(undefined);
    setError(undefined);
  };
  const send = () => {
    const reason = text?.trim() ?? '';
    if (reason === '') {
      setError({ messageKey: 'floor.receive.pauseReason.empty' });
      return;
    }
    sendReason(reason);
  };

  return {
    /** What is typed so far; nothing until "Other" opens the field. */
    text,
    error,
    open: () => write(''),
    write,
    close,
    send,
  };
}
