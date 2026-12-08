import { useRef } from 'react';
import { newCommandId } from './command-id';

/** One command id per user intent: a retry of the same key reuses it (ADR-0008). */
export function useIntentCommandId() {
  const intent = useRef<{ key: string; commandId: string } | null>(null);
  return {
    commandIdFor(key: string): string {
      if (intent.current?.key !== key) {
        intent.current = { key, commandId: newCommandId() };
      }
      return intent.current.commandId;
    },
    finish() {
      intent.current = null;
    },
  };
}
