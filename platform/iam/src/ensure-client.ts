import type { IamAuth } from './auth.js';
import type { IamEnv } from './env.js';

const scopes = ['openid', 'offline_access'];

type Where = {
  field: string;
  value: string;
};

type PublicClientRecord = {
  clientId: string;
  redirectUris: string[];
  postLogoutRedirectUris: string[];
  name: string;
  applicationType: 'web' | 'native';
  enableEndSession: boolean;
};

async function findOne<T>(auth: IamAuth, model: string, where: Where[]): Promise<T | null> {
  const ctx = await auth.$context;
  return ctx.adapter.findOne<T>({ model, where });
}

async function ensureApiResource(auth: IamAuth, env: IamEnv, now: Date): Promise<void> {
  const audience = env.IAM_API_AUDIENCE;
  const resource = await findOne<{ identifier: string }>(auth, 'oauthResource', [
    { field: 'identifier', value: audience },
  ]);
  if (resource) {
    return;
  }
  const ctx = await auth.$context;
  await ctx.adapter.create({
    model: 'oauthResource',
    data: {
      identifier: audience,
      name: `${env.IAM_DISPLAY_NAME} api`,
      allowedScopes: scopes,
      disabled: false,
      createdAt: now,
      updatedAt: now,
    },
  });
}

async function savePublicClient(
  auth: IamAuth,
  input: { record: PublicClientRecord; now: Date },
): Promise<void> {
  const ctx = await auth.$context;
  const record = input.record;
  // No client secret: a public client. The provider then requires PKCE S256.
  const fields = {
    redirectUris: record.redirectUris,
    postLogoutRedirectUris: record.postLogoutRedirectUris,
    skipConsent: true,
    enableEndSession: record.enableEndSession,
    tokenEndpointAuthMethod: 'none',
    grantTypes: ['authorization_code', 'refresh_token'],
    responseTypes: ['code'],
    scopes,
    name: record.name,
    requirePKCE: true,
    disabled: false,
    applicationType: record.applicationType,
    updatedAt: input.now,
  };
  const existing = await findOne<{ id: string }>(auth, 'oauthClient', [
    { field: 'clientId', value: record.clientId },
  ]);
  if (!existing) {
    await ctx.adapter.create({
      model: 'oauthClient',
      data: {
        clientId: record.clientId,
        createdAt: input.now,
        ...fields,
      },
    });
    return;
  }
  await ctx.adapter.update({
    model: 'oauthClient',
    where: [{ field: 'clientId', value: record.clientId }],
    update: fields,
  });
}

/** One audience row, then the link from this client to it. Shared by both public clients. */
async function linkClientToResource(
  auth: IamAuth,
  input: { env: IamEnv; clientId: string; now: Date },
): Promise<void> {
  const audience = input.env.IAM_API_AUDIENCE;
  await ensureApiResource(auth, input.env, input.now);
  const link = await findOne<{ id: string }>(auth, 'oauthClientResource', [
    { field: 'clientId', value: input.clientId },
    { field: 'resourceId', value: audience },
  ]);
  if (link) {
    return;
  }
  const ctx = await auth.$context;
  await ctx.adapter.create({
    model: 'oauthClientResource',
    data: {
      clientId: input.clientId,
      resourceId: audience,
      createdAt: input.now,
    },
  });
}

async function ensurePublicClient(
  auth: IamAuth,
  env: IamEnv,
  record: PublicClientRecord,
): Promise<void> {
  const now = new Date();
  await savePublicClient(auth, { record, now });
  await linkClientToResource(auth, { env, clientId: record.clientId, now });
}

export async function ensureWebClient(auth: IamAuth, env: IamEnv): Promise<void> {
  await ensurePublicClient(auth, env, {
    clientId: env.IAM_WEB_CLIENT_ID,
    redirectUris: env.IAM_WEB_REDIRECT_URIS,
    postLogoutRedirectUris: env.IAM_WEB_POST_LOGOUT_REDIRECT_URIS,
    name: `${env.IAM_DISPLAY_NAME} web`,
    applicationType: 'web',
    enableEndSession: true,
  });
}

/** A native client from an earlier id must not stay able to authorize. */
async function disableNativeClients(auth: IamAuth): Promise<void> {
  const ctx = await auth.$context;
  await ctx.adapter.updateMany({
    model: 'oauthClient',
    where: [{ field: 'applicationType', value: 'native' }],
    update: { disabled: true, updatedAt: new Date() },
  });
}

/**
 * No native settings: every native client row is disabled, and nothing new is
 * registered. When the id is set, this id is saved enabled after that, so a
 * cleared or changed id cannot start an authorization. The web client is unchanged.
 */
export async function ensureNativeClient(auth: IamAuth, env: IamEnv): Promise<void> {
  await disableNativeClients(auth);
  const native = env.nativeClient;
  if (!native) {
    return;
  }
  await ensurePublicClient(auth, env, {
    clientId: native.clientId,
    redirectUris: native.redirectUris,
    postLogoutRedirectUris: [],
    name: `${env.IAM_DISPLAY_NAME} native`,
    applicationType: 'native',
    enableEndSession: false,
  });
}
