/**
 * Redirect URIs for the optional native public client.
 * A custom scheme is accepted only when the provider accepts it
 * (the same rule as its `isNativePrivateUseRedirectUri`). Fragments and userinfo are refused
 * first. `http`, `https`, `javascript` and `data` are already outside that function.
 */

// The same rule as the OAuth provider's own check (RFC 8252 §7.1 and its host-bearing form), kept
// here because that check lives in a package this module does not depend on directly.
const reverseDomainScheme = /^[a-z](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;
const nonPrivateUseSchemes = new Set([
  'http:',
  'https:',
  'ws:',
  'wss:',
  'file:',
  'ftp:',
  'mailto:',
  'javascript:',
  'data:',
  'vbscript:',
  'blob:',
  'about:',
  'view-source:',
]);

/** An authority-free reverse-domain scheme, for example `com.loomtiq.field:/oauth/callback`. */
function isReverseDomainRedirect(uri: URL): boolean {
  const schemeSpecificPart = uri.href.slice(uri.protocol.length);
  return (
    !nonPrivateUseSchemes.has(uri.protocol) &&
    uri.host.length === 0 &&
    schemeSpecificPart.startsWith('/') &&
    !schemeSpecificPart.startsWith('//') &&
    reverseDomainScheme.test(uri.protocol.slice(0, -1))
  );
}

/** A non-reserved custom scheme with a host and a path, for example `loomtiq://field/oauth/callback`. */
function isHostBearingRedirect(uri: URL): boolean {
  return (
    !nonPrivateUseSchemes.has(uri.protocol) && uri.host.length > 0 && uri.pathname.startsWith('/')
  );
}

function isNativePrivateUseRedirectUri(uri: URL): boolean {
  return isReverseDomainRedirect(uri) || isHostBearingRedirect(uri);
}

export type NativeClient = {
  clientId: string;
  redirectUris: string[];
};

type NativeClientRead =
  | { status: 'absent' }
  | { status: 'ready'; client: NativeClient }
  | { status: 'invalid'; detail: string };

function invalid(setting: string, message: string): NativeClientRead {
  return { status: 'invalid', detail: `- ${setting}: ${message}` };
}

/** A custom scheme the provider will accept on a native client. */
function isCustomSchemeRedirect(value: string): boolean {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (value.includes('#') || url.username !== '' || url.password !== '') {
    return false;
  }
  return isNativePrivateUseRedirectUri(url);
}

function redirectUris(value: string): string[] | NativeClientRead {
  const items = value
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  if (items.length === 0) {
    return invalid('IAM_NATIVE_REDIRECT_URIS', 'required when IAM_NATIVE_CLIENT_ID is set');
  }
  for (const item of items) {
    if (!isCustomSchemeRedirect(item)) {
      return invalid('IAM_NATIVE_REDIRECT_URIS', `${item} must be a custom-scheme redirect URI`);
    }
  }
  return items;
}

function isUriList(value: string[] | NativeClientRead): value is string[] {
  return Array.isArray(value);
}

/**
 * The id is the switch. Unset, blank, or missing means no native client.
 * Redirect URIs are read only when the id is set.
 */
export function readNativeClient(
  clientIdSetting: string | undefined,
  redirectSetting: string | undefined,
  webClientId: string,
): NativeClientRead {
  const clientId = clientIdSetting?.trim() ?? '';
  if (clientId === '') {
    return { status: 'absent' };
  }
  if (clientId === webClientId) {
    return invalid('IAM_NATIVE_CLIENT_ID', 'must differ from IAM_WEB_CLIENT_ID');
  }
  const rawRedirects = redirectSetting?.trim() ?? '';
  if (rawRedirects === '') {
    return invalid('IAM_NATIVE_REDIRECT_URIS', 'required when IAM_NATIVE_CLIENT_ID is set');
  }
  const uris = redirectUris(rawRedirects);
  if (!isUriList(uris)) {
    return uris;
  }
  return { status: 'ready', client: { clientId, redirectUris: uris } };
}
