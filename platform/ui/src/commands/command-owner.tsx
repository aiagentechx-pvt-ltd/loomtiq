import { createContext, type ReactNode, useContext, useEffect } from 'react';
import { forgetOldCommands } from './kept-commands';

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
 * kept in the browser for that person only. Without it nothing is kept in the browser. When it
 * mounts it deletes what earlier commands, whoever sent them, no longer need.
 */
export function CommandOwnerProvider({ owner, children }: CommandOwnerProviderProps) {
  useEffect(() => forgetOldCommands(new Date()), []);
  return <CommandOwnerContext.Provider value={owner}>{children}</CommandOwnerContext.Provider>;
}

export function useCommandOwner(): CommandOwner | null {
  return useContext(CommandOwnerContext);
}
