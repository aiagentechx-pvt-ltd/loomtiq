import { useEffect, useRef, useState, type ElementRef } from 'react';
import type { TextInput } from 'react-native';
import type { CaptureMode } from './scan-dock-modes';

/** The typed text, the capture mode and the three ways a code reaches `onScan`. */
export function useScanDockInput(onScan: (code: string) => void, focusLent: boolean) {
  const inputRef = useRef<ElementRef<typeof TextInput>>(null);
  const cameraRead = useRef(false);
  const [text, setText] = useState('');
  const [mode, setMode] = useState<CaptureMode>('scanner');

  // The keyboard setting only applies on focus, so the field loses it and takes it again.
  useEffect(() => {
    inputRef.current?.blur();
    inputRef.current?.focus();
  }, [mode]);

  // A field that closes leaves the focus nowhere, and the next scan would be lost.
  useEffect(() => {
    if (!focusLent) inputRef.current?.focus();
  }, [focusLent]);

  const sendCode = (rawCode: string) => {
    const code = rawCode.trim();
    if (code.length === 0) {
      return false;
    }
    onScan(code);
    return true;
  };

  const sendTyped = () => {
    if (sendCode(text)) {
      setText('');
      inputRef.current?.focus();
    }
  };

  // The camera may report the same code more than once before it is hidden: only the first counts.
  const takeCameraCode = (code: string) => {
    if (cameraRead.current) {
      return;
    }
    cameraRead.current = sendCode(code);
    if (cameraRead.current) {
      setMode('scanner');
    }
  };

  const selectMode = (selected: CaptureMode) => {
    cameraRead.current = false;
    setMode(selected);
  };

  return { inputRef, text, setText, mode, sendTyped, takeCameraCode, selectMode };
}
