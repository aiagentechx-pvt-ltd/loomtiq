import { executeCommand, type CommandDefinition } from '@loomtiq/write';
import type { IntegrationDeps } from './deps';
import { signedIn, type IntegrationRequest } from './request';

/** Runs a command as the person who sent the request, with the permissions of their assignment. */
export async function runCommand<TInput, TResult>(
  { deps, request }: { readonly deps: IntegrationDeps; readonly request: IntegrationRequest },
  command: CommandDefinition<TInput, TResult>,
  body: unknown,
) {
  const { auth, loginId, permissions } = signedIn(request);
  const caller = {
    db: deps.db,
    catalogue: deps.catalogue,
    resolver: deps.resolver,
    auth,
    granted: permissions,
    scope: await deps.resolver.resolve(auth),
    actor: { type: 'user', id: auth.userId, label: loginId } as const,
  };
  return executeCommand(caller, command, body);
}
