import type { z } from 'zod';

/** Refuses a code that is listed more than once, at each repeat. */
export function addRepeatedCodeIssues(
  codes: readonly string[],
  path: (string | number)[],
  ctx: z.RefinementCtx,
): void {
  const seenCodes = new Set<string>();
  codes.forEach((repeatCode, index) => {
    if (seenCodes.has(repeatCode)) {
      ctx.addIssue({
        code: 'custom',
        path: [...path, index, 'code'],
        message: `Code "${repeatCode}" is listed more than once.`,
      });
    }
    seenCodes.add(repeatCode);
  });
}
