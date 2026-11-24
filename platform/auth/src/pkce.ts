import { createHash, randomBytes } from 'node:crypto';

/** RFC 7636 S256. The verifier stays on the server. */
export function createPkce(): { verifier: string; challenge: string } {
  const verifier = randomBytes(32).toString('base64url');
  const challenge = createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge };
}

export function randomUrlToken(): string {
  return randomBytes(16).toString('base64url');
}
