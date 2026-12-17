import { createSign } from 'node:crypto';
import {
  ProviderError,
  type ChannelProvider,
  type ProviderRequest,
  type ProviderResult,
} from '../ports';

/** The parts of a Google service-account key the sender uses. */
export interface FcmServiceAccount {
  clientEmail: string;
  /** PEM private key. Never logged and never put in an error. */
  privateKey: string;
  /** Where the signed JWT is exchanged for an access token. */
  tokenUri?: string;
}

export interface FcmConfig {
  serviceAccount: FcmServiceAccount;
  projectId: string;
  /** Called, before the error is thrown, with each token FCM refused as dead, so the host can remove it. */
  onDeadToken?: (tenantId: string, token: string) => Promise<void>;
  /** Defaults to the global `fetch`. Tests pass a fake. */
  fetch?: typeof fetch;
  now?: () => Date;
}

const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token';
const FCM_SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';
const JWT_LIFETIME_SECONDS = 3600;
/** The access token is replaced this long before Google says it expires. */
const REFRESH_MARGIN_MS = 60_000;
/** FCM's name for the custom key-value payload of a message. */
const CUSTOM_PAYLOAD_FIELD = 'data';
const DEAD_TOKEN_STATUSES = new Set(['UNREGISTERED', 'INVALID_ARGUMENT']);
const RETRYABLE_STATUSES = new Set(['UNAVAILABLE', 'INTERNAL']);

interface CachedAccessToken {
  value: string;
  expiresAt: number;
}

/**
 * Push over the FCM HTTP v1 API, one call per device token. The OAuth2 access token comes
 * from the service account (an RS256 JWT signed with `node:crypto`) and is kept until close
 * to its expiry. Errors say what happened and never carry the key, the JWT or the access token.
 */
export class FcmProvider implements ChannelProvider {
  private readonly fetchFn: typeof fetch;
  private readonly now: () => Date;
  private cached: CachedAccessToken | null = null;

  constructor(private readonly config: FcmConfig) {
    this.fetchFn = config.fetch ?? fetch;
    this.now = config.now ?? (() => new Date());
  }

  async send(request: ProviderRequest): Promise<ProviderResult> {
    const bearer = await this.accessToken();
    const url = `https://fcm.googleapis.com/v1/projects/${this.config.projectId}/messages:send`;
    const message = {
      token: request.to,
      notification: { ...(request.subject ? { title: request.subject } : {}), body: request.body },
      ...(request.data ? { [CUSTOM_PAYLOAD_FIELD]: request.data } : {}),
    };
    const response = await this.post(
      url,
      { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
      JSON.stringify({ message }),
    );

    if (!response.ok) {
      if (response.status === 401) this.cached = null;
      const error = await classify(response);
      if (error.errorClass === 'invalid_recipient')
        await this.config.onDeadToken?.(request.tenantId, request.to);
      throw error;
    }
    const sent = await readJson(response);
    return { providerMessageId: typeof sent.name === 'string' ? sent.name : undefined };
  }

  private async accessToken(): Promise<string> {
    const nowMs = this.now().getTime();
    if (this.cached && this.cached.expiresAt - REFRESH_MARGIN_MS > nowMs) return this.cached.value;

    const account = this.config.serviceAccount;
    const tokenUri = account.tokenUri ?? DEFAULT_TOKEN_URI;
    const form = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: this.signedJwt(account, tokenUri, nowMs),
    });
    const response = await this.post(
      tokenUri,
      { 'Content-Type': 'application/x-www-form-urlencoded' },
      form.toString(),
    );
    if (!response.ok) {
      throw new ProviderError(
        `Google token endpoint answered with status ${response.status}`,
        response.status >= 500 ? 'transient' : 'permanent',
      );
    }
    const granted = await readJson(response);
    const { access_token: accessToken, expires_in: expiresIn } = granted;
    if (typeof accessToken !== 'string' || accessToken === '') {
      throw new ProviderError('Google token endpoint returned no access token', 'permanent');
    }
    const lifetimeSeconds = typeof expiresIn === 'number' ? expiresIn : JWT_LIFETIME_SECONDS;
    this.cached = { value: accessToken, expiresAt: nowMs + lifetimeSeconds * 1000 };
    return accessToken;
  }

  private signedJwt(account: FcmServiceAccount, audience: string, nowMs: number): string {
    const issuedAt = Math.floor(nowMs / 1000);
    const header = base64Url({ alg: 'RS256', typ: 'JWT' });
    const claims = base64Url({
      iss: account.clientEmail,
      scope: FCM_SCOPE,
      aud: audience,
      iat: issuedAt,
      exp: issuedAt + JWT_LIFETIME_SECONDS,
    });
    const unsigned = `${header}.${claims}`;
    try {
      return `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(account.privateKey, 'base64url')}`;
    } catch {
      throw new ProviderError(
        'The FCM service account key could not sign a token request',
        'permanent',
      );
    }
  }

  private async post(
    url: string,
    headers: Record<string, string>,
    body: string,
  ): Promise<Response> {
    try {
      return await this.fetchFn(url, { method: 'POST', headers, body });
    } catch {
      throw new ProviderError('FCM request could not be completed', 'transient');
    }
  }
}

/** The JSON object of an answer, or an empty one when the body is not an object. */
async function readJson(response: Response): Promise<Record<string, unknown>> {
  const body: unknown = await response.json().catch(() => null);
  return typeof body === 'object' && body !== null ? Object.fromEntries(Object.entries(body)) : {};
}

function base64Url(value: object): string {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}

/** Reads FCM's error status (`UNREGISTERED`, `UNAVAILABLE` and so on) and maps it to notify's error classes. */
async function classify(response: Response): Promise<ProviderError> {
  const { error } = await readJson(response);
  const status =
    typeof error === 'object' &&
    error !== null &&
    'status' in error &&
    typeof error.status === 'string'
      ? error.status
      : '';
  const message = `FCM answered with status ${response.status}${status ? ` ${status}` : ''}`;
  if (DEAD_TOKEN_STATUSES.has(status) || response.status === 404)
    return new ProviderError(message, 'invalid_recipient');
  if (response.status === 429 || status === 'QUOTA_EXCEEDED') {
    const seconds = Number(response.headers.get('retry-after'));
    return new ProviderError(
      message,
      'rate_limited',
      Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : undefined,
    );
  }
  if (RETRYABLE_STATUSES.has(status) || response.status >= 500 || response.status === 401)
    return new ProviderError(message, 'transient');
  return new ProviderError(message, 'permanent');
}
