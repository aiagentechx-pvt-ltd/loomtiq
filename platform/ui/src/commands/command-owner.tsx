import { createContext, type ReactNode, useContext } from 'react';

/** Who sends the commands of the screens inside, and the branch they are sent to. */
export interface CommandOwner {
  tenantId: string;
  personId: string;
  /** Null for a person who works in no branch, such as a supplier user. */
  branchId: string | null;
}

const CommandOwnerContext = createContext<CommandOwner | null>(null);

export interface CommandOwnerProviderProps {
  owner: CommandOwner;
  children: ReactNode;
}

/**
 * Says whose commands the screens inside send, so that a command whose result is not known can be
 * kept in the browser for that person only. Without it nothing is kept in the browser.
 */
export function CommandOwnerProvider({ owner, children }: CommandOwnerProviderProps) {
  return <CommandOwnerContext.Provider value={owner}>{children}</CommandOwnerContext.Provider>;
}

export function useCommandOwner(): CommandOwner | null {
  return useContext(CommandOwnerContext);
}
