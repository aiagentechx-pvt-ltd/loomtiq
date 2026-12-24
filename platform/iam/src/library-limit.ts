/**
 * Better Auth's own limit, lifted for one path that has a limit of its own. The library's limit
 * counts all callers behind one address together, and its count grows for as long as requests are
 * less than a window apart, so steady requests always reach it.
 */
export function withoutLibraryLimit(ownPath: string) {
  return {
    pathMatcher: (path: string) => path === ownPath,
    window: 1,
    max: Number.MAX_SAFE_INTEGER,
  };
}
