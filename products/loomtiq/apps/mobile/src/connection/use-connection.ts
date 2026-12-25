import { useEffect, useMemo, useRef, useState } from 'react';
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
  // Every check and every call result takes a number; an answer older than the latest is dropped,
  // so a slow check can never undo what a newer call or check found.
  const latest = useRef(0);

  useEffect(() => {
    const check = () => {
      latest.current += 1;
      const mine = latest.current;
      void probeApi(apiBaseUrl, fetchImpl).then((answer) => {
        if (mine === latest.current) setConnection(answer);
      });
    };
    check();
    const timer = setInterval(check, CONNECTION_CHECK_SECONDS * MILLISECONDS_PER_SECOND);
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        check();
      }
    });
    return () => {
      latest.current += 1;
      clearInterval(timer);
      appState.remove();
    };
  }, [apiBaseUrl, fetchImpl]);

  const report = useMemo<ConnectionReport>(
    () => ({
      callSucceeded: () => {
        latest.current += 1;
        setConnection('online');
      },
      // A failure with a status means the server answered, so the device is online. One without says
      // nothing about the server: a file refused on the device, or a file store that failed.
      callFailed: (error) => {
        if (!(error instanceof FieldApiError)) {
          return;
        }
        const unreachable = error.kind === FieldApiErrorKind.unreachable;
        if (!unreachable && error.status === undefined) {
          return;
        }
        latest.current += 1;
        setConnection(unreachable ? 'offline' : 'online');
      },
    }),
    [],
  );

  return { connection, report };
}
