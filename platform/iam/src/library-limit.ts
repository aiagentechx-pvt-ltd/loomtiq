/**
 * Better Auth's own limit, lifted for one path that has a limit of its own. The library's limit
 * counts all callers behind one address together, and its count starts again only after a pause as
 * long as its window, which steady requests never make.
 */
export function withoutLibraryLimit(ownPath: string) {
  return {
    pathMatcher: (path: string) => path === ownPath,
    window: 1,
    max: Number.MAX_SAFE_INTEGER,
  };
}
