import { useEffect, useRef, useState } from 'react';
import { useBlocker } from 'react-router';
import type { ItemFormProps } from '@loomtiq/master-data/ui';
import { useSession } from '../../session/session';

type LeavingProps = Pick<
  ItemFormProps,
  'onDirtyChange' | 'leaving' | 'onLeavingStay' | 'onLeavingLeave'
>;

/**
 * Asks before the user leaves unsaved changes of the item or of its open variant. With both
 * unsaved, the variant asks first, because its drawer lies over the form.
 */
export function useItemLeaving(): {
  form: LeavingProps;
  variant: LeavingProps;
  /** A new key closes a variant that the user has left while the form still asks. */
  variantKey: number;
} {
  const { setDirty: setSessionDirty } = useSession();
  // The ref answers a navigation that starts before the next render, such as the one after a save.
  const unsaved = useRef({ form: false, variant: false });
  const [variantUnsaved, setVariantUnsaved] = useState(false);
  const [variantKey, setVariantKey] = useState(0);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      (unsaved.current.form || unsaved.current.variant) &&
      currentLocation.pathname !== nextLocation.pathname,
  );
  const blocked = blocker.state === 'blocked';

  useEffect(
    () => () => {
      setSessionDirty(false);
    },
    [setSessionDirty],
  );

  function note(change: Partial<typeof unsaved.current>) {
    unsaved.current = { ...unsaved.current, ...change };
    setVariantUnsaved(unsaved.current.variant);
    setSessionDirty(unsaved.current.form || unsaved.current.variant);
  }
  const onLeavingStay = () => blocker.reset?.();
  const leavePage = () => blocker.proceed?.();
  return {
    form: {
      onDirtyChange: (form) => {
        note({ form });
      },
      leaving: blocked && !variantUnsaved,
      onLeavingStay,
      onLeavingLeave: leavePage,
    },
    variant: {
      onDirtyChange: (variant) => {
        note({ variant });
      },
      leaving: blocked && variantUnsaved,
      onLeavingStay,
      onLeavingLeave: () => {
        if (unsaved.current.form) {
          setVariantKey((key) => key + 1);
        } else {
          leavePage();
        }
      },
    },
    variantKey,
  };
}
