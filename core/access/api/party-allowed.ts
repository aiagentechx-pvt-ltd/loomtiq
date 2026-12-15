import { SetMetadata } from '@nestjs/common';

export const PARTY_ALLOWED = 'loomtiq:access:party-allowed';

/**
 * Marks an `@Authenticated` route a supplier user may call. Mark a route only when a supplier user
 * needs it, never an administration route.
 */
export function PartyAllowed(): ClassDecorator & MethodDecorator {
  return SetMetadata(PARTY_ALLOWED, true);
}
