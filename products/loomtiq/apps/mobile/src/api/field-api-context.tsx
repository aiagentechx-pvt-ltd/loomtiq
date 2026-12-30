import { createContext, useContext, useEffect, useMemo, useRef, type ReactNode } from 'react';
import {
  SignInError,
  SignInErrorCode,
  createFieldApi,
  type FieldApi,
  type SignInSession,
} from '@loomtiq/mobile-kit';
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

/** The session's access token. Calls `onRefused` when the sign-in service no longer accepts the session. */
function useAccessToken(session: SignInSession, onRefused: () => void) {
  const latestOnRefused = useRef(onRefused);
  latestOnRefused.current = onRefused;
  // PhaseScreen mounts the provider for one person's session, so unmounting means that they left.
  const personLeft = useRef(false);
  useEffect(() => {
    personLeft.current = false;
    return () => {
      personLeft.current = true;
    };
  }, []);
  return useMemo(
    () => async () => {
      let accessToken;
      try {
        accessToken = await session.accessToken();
      } catch (error) {
        const refused = error instanceof SignInError && error.code === SignInErrorCode.signedOut;
        // A late refusal of the last person's session must not sign the next one out.
        if (refused && !personLeft.current) {
          latestOnRefused.current();
        }
        throw error;
      }
      if (personLeft.current) {
        // It could be the next person's token, and this call is the last person's work.
        throw new SignInError(SignInErrorCode.signedOut, 'The person has signed out.');
      }
      return accessToken;
    },
    [session],
  );
}

/** Every call a screen makes reports to the connection, so Offline shows without waiting for a check. */
export function FieldApiProvider({
  session,
  settings,
  report,
  onSessionRefused,
  children,
}: {
  session: SignInSession;
  settings: Pick<AppSettings, 'apiBaseUrl'>;
  report: ConnectionReport;
  onSessionRefused: () => void;
  children: ReactNode;
}) {
  const accessToken = useAccessToken(session, onSessionRefused);
  // One client per session: a new one on every render would hand screens a changing dependency.
  const api = useMemo<FieldApi>(() => {
    const client = createFieldApi({
      apiBaseUrl: settings.apiBaseUrl,
      accessToken,
    });
    return {
      read: (path, schema) => watched(client.read(path, schema), report),
      readPlain: (path, schema) => watched(client.readPlain(path, schema), report),
      send: (path, body, schema) => watched(client.send(path, body, schema), report),
      upload: (file, rules) => watched(client.upload(file, rules), report),
    };
  }, [accessToken, settings.apiBaseUrl, report]);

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
