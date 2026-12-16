import { AuthRequest, ResponseType } from 'expo-auth-session';
import type { AuthSessionResult } from 'expo-auth-session';
import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import type {
  AuthorizationBrowser,
  AuthorizationRedirect,
  AuthorizationSecrets,
} from '../sign-in/ports';

/** 32 bytes is 43 characters of base64url, the shortest verifier RFC 7636 allows. */
const PKCE_BYTES = 32;

const BASE64_URL_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

// A web popup has to be closed from the page that loaded this module.
WebBrowser.maybeCompleteAuthSession();

export function createAuthorizationBrowser(): AuthorizationBrowser {
  return { createSecrets, open };
}

async function createSecrets(): Promise<AuthorizationSecrets> {
  const codeVerifier = bytesToBase64Url(await Crypto.getRandomBytesAsync(PKCE_BYTES));
  const challenge = await Crypto.digestStringAsync(
    Crypto.CryptoDigestAlgorithm.SHA256,
    codeVerifier,
    { encoding: Crypto.CryptoEncoding.BASE64 },
  );
  return {
    codeVerifier,
    codeChallenge: base64ToBase64Url(challenge),
    state: bytesToBase64Url(await Crypto.getRandomBytesAsync(PKCE_BYTES)),
    nonce: bytesToBase64Url(await Crypto.getRandomBytesAsync(PKCE_BYTES)),
  };
}

async function open(authorizationUrl: string, redirectUri: string): Promise<AuthorizationRedirect> {
  const result = await WebBrowser.openAuthSessionAsync(authorizationUrl, redirectUri);
  if (result.type !== 'success') {
    throw new Error('The sign-in browser was closed before it redirected.');
  }
  return codeFromRedirect(authorizationUrl, redirectUri, result.url);
}

function codeFromRedirect(
  authorizationUrl: string,
  redirectUri: string,
  callbackUrl: string,
): AuthorizationRedirect {
  const authorization = new URL(authorizationUrl);
  const clientId = authorization.searchParams.get('client_id');
  const state = authorization.searchParams.get('state');
  if (!clientId || !state) {
    throw new Error('The authorization request is missing a client id or a state.');
  }
  const request = new AuthRequest({
    clientId,
    redirectUri,
    state,
    usePKCE: false,
    responseType: ResponseType.Code,
  });
  const parsed = request.parseReturnUrl(callbackUrl);
  if (parsed.type !== 'success') {
    throw new Error(`The sign-in redirect was refused: ${redirectDetail(parsed)}.`);
  }
  const code = parsed.params['code'];
  const returnedState = parsed.params['state'];
  if (!code || !returnedState) {
    throw new Error('The sign-in redirect did not include a code and a state.');
  }
  return { code, state: returnedState };
}

function redirectDetail(parsed: AuthSessionResult): string {
  if (parsed.type === 'error' && parsed.error) {
    return parsed.error.message;
  }
  return parsed.type;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let output = '';
  for (let index = 0; index < bytes.length; index += 3) {
    const first = byteAt(bytes, index);
    const second = bytes[index + 1];
    const third = bytes[index + 2];
    output += characterAt(first >> 2);
    output += characterAt(((first & 0x03) << 4) | ((second ?? 0) >> 4));
    if (second === undefined) {
      continue;
    }
    output += characterAt(((second & 0x0f) << 2) | ((third ?? 0) >> 6));
    if (third === undefined) {
      continue;
    }
    output += characterAt(third & 0x3f);
  }
  return output;
}

function byteAt(bytes: Uint8Array, index: number): number {
  const byte = bytes[index];
  if (byte === undefined) {
    throw new Error(`Random byte ${index} is missing.`);
  }
  return byte;
}

function characterAt(index: number): string {
  const character = BASE64_URL_ALPHABET[index];
  if (character === undefined) {
    throw new Error(`Base64url index ${index} is outside the alphabet.`);
  }
  return character;
}

function base64ToBase64Url(value: string): string {
  return value.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}
