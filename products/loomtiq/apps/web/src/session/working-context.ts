import { workingContextSchema, type WorkingContext } from '@loomtiq/contracts';

/**
 * `GET /auth/context`. Throws on a refused read or a body that is not the
 * contract shape, so the caller can fall back. Loaded on demand: full zod stays off the sign-in path.
 */
export async function readWorkingContext(): Promise<WorkingContext> {
  const response = await fetch('/auth/context', { credentials: 'same-origin' });
  if (!response.ok) {
    throw new Error(`GET /auth/context answered ${String(response.status)}`);
  }
  const body = (await response.json()) as { data?: unknown };
  return workingContextSchema.parse(body.data);
}
