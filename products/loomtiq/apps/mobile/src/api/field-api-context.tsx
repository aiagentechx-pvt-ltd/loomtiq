import { createContext, useContext, useMemo, type ReactNode } from 'react';
import { createFieldApi, type FieldApi, type SignInSession } from '@loomtiq/mobile-kit';
import type { ConnectionReport } from '../connection/use-connection';
import type { AppSettings } from '../settings';

const FieldApiContext = createContext<FieldApi | undefined>(undefined);

/** Tells the connection how a call ended, then passes the answer or the error on unchanged. */
function watched<T>(call: Promise<T>, report: ConnectionReport): Promise<T> {
  return call.then(
    (answer) => {
      report.callSucceeded();
      return answer;
    },
    (error: unknown) => {
      report.callFailed(error);
      throw error;
    },
  );
}

/** Every call a screen makes reports to the connection, so Offline shows without waiting for a check. */
export function FieldApiProvider({
  session,
  settings,
  report,
  children,
}: {
  session: SignInSession;
  settings: Pick<AppSettings, 'apiBaseUrl'>;
  report: ConnectionReport;
  children: ReactNode;
}) {
  // One client per session: a new one on every render would hand screens a changing dependency.
  const api = useMemo<FieldApi>(() => {
    const client = createFieldApi({
      apiBaseUrl: settings.apiBaseUrl,
      accessToken: () => session.accessToken(),
    });
    return {
      read: (path, schema) => watched(client.read(path, schema), report),
      send: (path, body, schema) => watched(client.send(path, body, schema), report),
    };
  }, [session, settings.apiBaseUrl, report]);

  return <FieldApiContext.Provider value={api}>{children}</FieldApiContext.Provider>;
}

/** The API client of the signed-in session. */
export function useFieldApi(): FieldApi {
  const api = useContext(FieldApiContext);
  if (api === undefined) {
    throw new Error('useFieldApi needs a FieldApiProvider above it.');
  }
  return api;
}
