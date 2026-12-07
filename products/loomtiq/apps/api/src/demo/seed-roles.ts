import { createRoleCommand } from '@loomtiq/access';
import { executeWrite, type WriteCaller } from '@loomtiq/write';
import { demoRoles } from './seed-data';
import type { SeedActor } from './seed-context';

/** Makes the working roles through the access write path. People are added on the Users screen. */
export async function seedRoles(input: {
  readonly actor: SeedActor;
  readonly caller: WriteCaller;
}): Promise<void> {
  const { catalogue } = input.actor;
  const unknownKeys = demoRoles.flatMap((role) =>
    role.permissionKeys.filter((key) => !catalogue.has(key)),
  );
  // The role command drops keys it does not know, so a misspelt key would give a role silently less.
  if (unknownKeys.length > 0) {
    throw new Error(
      `Demo roles name permissions that are not registered: ${unknownKeys.join(', ')}.`,
    );
  }
  const command = createRoleCommand(catalogue);
  for (const role of demoRoles) {
    await executeWrite(input.caller, command, {
      code: role.code,
      name: role.name,
      permissionKeys: [...role.permissionKeys],
    });
  }
}
