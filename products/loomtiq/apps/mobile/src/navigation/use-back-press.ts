import { useEffect, useRef } from 'react';
import { BackHandler } from 'react-native';

/** Takes over the Android Back button while the component that calls it is shown. */
export function useBackPress(onBack: () => void): void {
  const latestOnBack = useRef(onBack);
  latestOnBack.current = onBack;
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      latestOnBack.current();
      return true;
    });
    return () => subscription.remove();
  }, []);
}
