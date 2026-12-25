import { useEffect, useRef, useState } from 'react';

/** How a form and its page agree on leaving it. */
export interface LeavingProps {
  onDirtyChange?: (dirty: boolean) => void;
  /** The user asked for another page while the form has changes. */
  leaving?: boolean;
  onLeavingStay?: () => void;
  onLeavingLeave?: () => void;
}

export interface FormExitProps<Saved> extends LeavingProps {
  onSaved: (record: Saved) => void;
  onCancel: () => void;
}

interface FormState<Saved> {
  readonly dirty: boolean;
  readonly saving: boolean;
  /** The saved record, or null when it was not saved. */
  readonly save: () => Promise<Saved | null>;
}

/** The ways out of the form: a save, Cancel, and the page's own links. Unsaved changes ask first. */
export function useFormExit<Saved>(
  { dirty, saving, save }: FormState<Saved>,
  props: FormExitProps<Saved>,
) {
  const [isClosing, setIsClosing] = useState(false);
  // The user can leave, or ask to, while a save runs. Its answer needs the props of that moment.
  const latest = useRef(props);
  latest.current = props;
  const hasLeft = useHasLeft();

  // A save reports no changes as it ends, but the user may have typed on while it ran.
  useEffect(() => {
    latest.current.onDirtyChange?.(dirty);
  }, [dirty, saving]);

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
    /** Goes to the page the user asked for, or else to where the page shows a saved record. */
    save: async () => {
      if (saving) {
        return;
      }
      const record = await save();
      if (hasLeft.current) {
        return;
      }
      if (record) {
        moveOn(() => {
          latest.current.onSaved(record);
        });
      } else {
        stay();
      }
    },
  };
}

/** True once the form is gone from the page. */
function useHasLeft() {
  const hasLeft = useRef(false);
  useEffect(() => {
    hasLeft.current = false;
    return () => {
      hasLeft.current = true;
    };
  }, []);
  return hasLeft;
}
