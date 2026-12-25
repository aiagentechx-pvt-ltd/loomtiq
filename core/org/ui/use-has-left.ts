import { useEffect, useRef, type RefObject } from 'react';

/** True once the form is gone from the page. A save that ends later must not move the page again. */
export function useHasLeft(): RefObject<boolean> {
  const hasLeft = useRef(false);
  useEffect(() => {
    hasLeft.current = false;
    return () => {
      hasLeft.current = true;
    };
  }, []);
  return hasLeft;
}
