import { useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import type { MessageKey } from '@loomtiq/i18n';
import { FieldApiError, FieldApiErrorKind, probeApi, type Reachability } from '@loomtiq/mobile-kit';

/** How often the app asks the server whether it can be reached. */
export const CONNECTION_CHECK_SECONDS = 30;

const MILLISECONDS_PER_SECOND = 1000;

/** What the screens' API calls tell the connection, so a failed call shows at once, not at the next check. */
export interface ConnectionReport {
  callSucceeded: () => void;
  callFailed: (error: unknown) => void;
}

/** The status strip's words for a connection. */
export function connectionStatusKey(connection: Reachability): MessageKey {
  return connection === 'online' ? 'shell.connection.online' : 'shell.connection.offline';
}

/**
 * Online or Offline from real checks: `/health` at start, every `CONNECTION_CHECK_SECONDS` and when
 * the app returns to the foreground. Until the first answer the device is not called online.
 */
export function useConnection(apiBaseUrl: string, fetchImpl?: typeof fetch) {
  const [connection, setConnection] = useState<Reachability>('offline');

  useEffect(() => {
    const check = () => {
      probeApi(apiBaseUrl, fetchImpl).then(setConnection);
    };
    check();
    const timer = setInterval(check, CONNECTION_CHECK_SECONDS * MILLISECONDS_PER_SECOND);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        check();
      }
    });
    return () => {
      clearInterval(timer);
      appState.remove();
    };
  }, [apiBaseUrl, fetchImpl]);

  const report = useMemo<ConnectionReport>(
    () => ({
      callSucceeded: () => setConnection('online'),
      // Any other failure means the server answered, so it says nothing against the connection.
      callFailed: (error) => {
        if (error instanceof FieldApiError && error.kind === FieldApiErrorKind.unreachable) {
          setConnection('offline');
        }
      },
    }),
    [],
  );

  return { connection, report };
}
