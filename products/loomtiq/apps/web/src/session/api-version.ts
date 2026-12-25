/** The version the api serves its module routes under (engineering standards §9). */
const API_VERSION_PATH = '/v1';

/** Sign-in routes keep their own path: the identity provider's redirects name them. */
const UNVERSIONED_ROOT = /^\/auth(?:[/?#]|$)/;
const VERSIONED_ROOT = new RegExp(`^${API_VERSION_PATH}(?:[/?#]|$)`);

function needsVersion(input: RequestInfo | URL): input is string {
  if (typeof input !== 'string') return false;
  if (!input.startsWith('/') || input.startsWith('//')) return false;
  return !UNVERSIONED_ROOT.test(input) && !VERSIONED_ROOT.test(input);
}

/**
 * `fetch` that sends every app-relative path to the api under `/v1`, so no client that calls `fetch`
 * names the version. A plain link does not pass through here and names it itself.
 * Paths under `/auth`, paths already under `/v1` and absolute URLs (a storage upload, for one) pass unchanged.
 */
export function withApiVersion(base: typeof fetch): typeof fetch {
  return (input, init) => base(needsVersion(input) ? `${API_VERSION_PATH}${input}` : input, init);
}
