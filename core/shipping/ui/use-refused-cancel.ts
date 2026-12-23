import { useRef, useState } from 'react';

/** A cancel the server refused because the dispatch is no longer ready. */
export interface RefusedCancel {
  number: string;
  words: string;
}

/** The refused cancel the board tells about, until it is closed or a later cancel works. */
export function useRefusedCancel(reload: () => void) {
  const [refusedCancel, setRefusedCancel] = useState<RefusedCancel | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  return {
    refusedCancel,
    /** The page title: it takes the focus when the message, which held it, goes away. */
    heading,
    closeRefusedCancel: () => {
      setRefusedCancel(null);
      heading.current?.focus();
    },
    /** Null after a cancel that worked. */
    reloadAfterCancel: (refused: RefusedCancel | null) => {
      setRefusedCancel(refused);
      reload();
    },
  };
}
