import { useEffect, useRef } from 'react';
import type { Reachability } from '@loomtiq/mobile-kit';

/** Calls `onReturn` when the connection comes back after it was lost. */
export function useWhenConnectionReturns(connection: Reachability, onReturn: () => void): void {
  const before = useRef(connection);
  useEffect(() => {
    if (before.current === 'offline' && connection === 'online') onReturn();
    before.current = connection;
  }, [connection, onReturn]);
}
