import { z } from 'zod';

const accessTokenClaimsSchema = z.object({ login_id: z.string().min(1) });

export interface SignedInPerson {
  employeeCode: string;
}

/**
 * Reads who the access token was issued to. The token is not verified here: the API checks it on
 * every request, and the app only uses the claim to say whose session this device holds.
 */
export function signedInPersonFrom(accessToken: string): SignedInPerson | null {
  const payload = accessToken.split('.')[1];
  if (payload === undefined) {
    return null;
  }
  try {
    const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
    const claims = accessTokenClaimsSchema.safeParse(JSON.parse(atob(base64)));
    return claims.success ? { employeeCode: claims.data.login_id } : null;
  } catch {
    return null;
  }
}
