import { createContext, useContext } from 'react';

const SessionActivityContext = createContext<() => void>(() => undefined);

export const SessionActivityProvider = SessionActivityContext.Provider;

/** Call it for work that is no touch, such as a scan: it restarts the idle time like a touch does. */
export function useSessionActivity(): () => void {
  return useContext(SessionActivityContext);
}
