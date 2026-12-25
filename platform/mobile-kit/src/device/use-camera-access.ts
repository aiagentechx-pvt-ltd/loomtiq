import { useCameraPermissions } from 'expo-camera';
import { useEffect, useRef } from 'react';
import { decideCameraAccess } from '../scan/camera-access';

/**
 * Whether the camera may be drawn. Asks for permission once per mount, and calls `onRefused` once
 * when the person refused it.
 */
export function useCameraAccess(onRefused: () => void): boolean {
  const [permission, requestPermission] = useCameraPermissions();
  const asked = useRef(false);
  const refusedReported = useRef(false);
  const onRefusedRef = useRef(onRefused);
  onRefusedRef.current = onRefused;
  const access = decideCameraAccess(permission, asked.current);

  useEffect(() => {
    const reportRefused = (): void => {
      if (refusedReported.current) {
        return;
      }
      refusedReported.current = true;
      onRefusedRef.current();
    };
    if (access === 'refused') {
      reportRefused();
      return;
    }
    if (access !== 'ask') {
      return;
    }
    asked.current = true;
    requestPermission()
      .then((answer) => {
        if (!answer.granted) {
          reportRefused();
        }
      })
      .catch(reportRefused);
  }, [access, requestPermission]);

  return access === 'granted';
}
