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
  isVariantUnsaved: boolean;
} {
  const { setDirty: setSessionDirty } = useSession();
  // The ref answers a navigation that starts before the next render, such as the one after a save.
  const unsaved = useRef({ isFormUnsaved: false, isVariantUnsaved: false });
  const [isVariantUnsaved, setIsVariantUnsaved] = useState(false);
  const [variantKey, setVariantKey] = useState(0);
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      (unsaved.current.isFormUnsaved || unsaved.current.isVariantUnsaved) &&
      currentLocation.pathname !== nextLocation.pathname,
  );
  const blocked = blocker.state === 'blocked';

  useEffect(
    () => () => {
      setSessionDirty(false);
    },
    [setSessionDirty],
  );

  function recordUnsaved(change: Partial<typeof unsaved.current>) {
    unsaved.current = { ...unsaved.current, ...change };
    setIsVariantUnsaved(unsaved.current.isVariantUnsaved);
    setSessionDirty(unsaved.current.isFormUnsaved || unsaved.current.isVariantUnsaved);
  }
  const onLeavingStay = () => blocker.reset?.();
  const leavePage = () => blocker.proceed?.();
  return {
    form: {
      onDirtyChange: (isFormUnsaved) => {
        recordUnsaved({ isFormUnsaved });
      },
      leaving: blocked && !isVariantUnsaved,
      onLeavingStay,
      onLeavingLeave: leavePage,
    },
    variant: {
      onDirtyChange: (isVariantDirty) => {
        recordUnsaved({ isVariantUnsaved: isVariantDirty });
      },
      leaving: blocked && isVariantUnsaved,
      onLeavingStay,
      onLeavingLeave: () => {
        if (unsaved.current.isFormUnsaved) {
          setVariantKey((key) => key + 1);
        } else {
          leavePage();
        }
      },
    },
    variantKey,
    isVariantUnsaved,
  };
}
