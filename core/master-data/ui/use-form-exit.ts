import { useEffect, useRef, useState } from 'react';
import type { ItemData } from '@loomtiq/contracts';

export interface FormExitProps {
  onDirtyChange?: (dirty: boolean) => void;
  onSaved: (item: ItemData) => void;
  onCancel: () => void;
  /** The user asked for another page while the form has changes. */
  leaving?: boolean;
  onLeavingStay?: () => void;
  onLeavingLeave?: () => void;
}

interface FormState {
  readonly dirty: boolean;
  readonly saving: boolean;
  /** The saved item, or null when it was not saved. */
  readonly save: () => Promise<ItemData | null>;
}

/** The ways out of the form: a save, Cancel, and the page's own links. Unsaved changes ask first. */
export function useFormExit({ dirty, saving, save }: FormState, props: FormExitProps) {
  const [isClosing, setIsClosing] = useState(false);
  // The user can leave, or ask to, while a save runs. Its answer needs the props of that moment.
  const latest = useRef(props);
  latest.current = props;
  const hasLeft = useRef(false);

  useEffect(() => {
    hasLeft.current = false;
    return () => {
      hasLeft.current = true;
    };
  }, []);

  useEffect(() => {
    latest.current.onDirtyChange?.(dirty);
  }, [dirty]);

  function moveOn(next: () => void) {
    const { leaving, onLeavingLeave, onDirtyChange } = latest.current;
    setIsClosing(false);
    // The page may move on at once, before the effect above has run.
    onDirtyChange?.(false);
    if (leaving) {
      onLeavingLeave?.();
    } else {
      next();
    }
  }

  function stay() {
    setIsClosing(false);
    latest.current.onLeavingStay?.();
  }

  return {
    isAsking: isClosing || props.leaving === true,
    stay,
    discard: () => {
      hasLeft.current = true;
      moveOn(props.onCancel);
    },
    cancel: () => {
      if (dirty) {
        setIsClosing(true);
      } else {
        props.onCancel();
      }
    },
    /** Goes to the page the user asked for, or else to where the page shows a saved item. */
    save: async () => {
      if (saving) {
        return;
      }
      const item = await save();
      if (hasLeft.current) {
        return;
      }
      if (item) {
        moveOn(() => {
          latest.current.onSaved(item);
        });
      } else {
        stay();
      }
    },
  };
}
