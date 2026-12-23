import { createContext, useContext } from 'react';

const SessionActivityContext = createContext<() => boolean>(() => true);

export const SessionActivityProvider = SessionActivityContext.Provider;

/**
 * Call it for work that is no touch, such as a scan: it restarts the idle time like a touch does.
 * False means that the session is over and the work must not be done: it could be another person's.
 */
export function useSessionActivity(): () => boolean {
  return useContext(SessionActivityContext);
}
