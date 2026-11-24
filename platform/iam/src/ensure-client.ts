import type { IamAuth } from './auth.js';
import type { IamEnv } from './env.js';

const scopes = ['openid', 'offline_access'];

type Where = {
  field: string;
  value: string;
};

async function findOne<T>(auth: IamAuth, model: string, where: Where[]): Promise<T | null> {
  const ctx = await auth.$context;
  return ctx.adapter.findOne<T>({ model, where });
}

export async function ensureWebClient(auth: IamAuth, env: IamEnv): Promise<void> {
  const ctx = await auth.$context;
  const now = new Date();
  const audience = env.IAM_API_AUDIENCE;
  const clientId = env.IAM_WEB_CLIENT_ID;

  const resource = await findOne<{ identifier: string }>(auth, 'oauthResource', [
    { field: 'identifier', value: audience },
  ]);
  if (!resource) {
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

  const clientFields = {
    redirectUris: env.IAM_WEB_REDIRECT_URIS,
    postLogoutRedirectUris: env.IAM_WEB_POST_LOGOUT_REDIRECT_URIS,
    skipConsent: true,
    enableEndSession: true,
    tokenEndpointAuthMethod: 'none',
    grantTypes: ['authorization_code', 'refresh_token'],
    responseTypes: ['code'],
    scopes,
    name: `${env.IAM_DISPLAY_NAME} web`,
    requirePKCE: true,
    disabled: false,
    applicationType: 'web',
    updatedAt: now,
  };

  const existing = await findOne<{ id: string }>(auth, 'oauthClient', [
    { field: 'clientId', value: clientId },
  ]);
  if (!existing) {
    await ctx.adapter.create({
      model: 'oauthClient',
      data: {
        clientId,
        createdAt: now,
        ...clientFields,
      },
    });
  } else {
    await ctx.adapter.update({
      model: 'oauthClient',
      where: [{ field: 'clientId', value: clientId }],
      update: clientFields,
    });
  }

  const link = await findOne<{ id: string }>(auth, 'oauthClientResource', [
    { field: 'clientId', value: clientId },
    { field: 'resourceId', value: audience },
  ]);
  if (!link) {
    await ctx.adapter.create({
      model: 'oauthClientResource',
      data: {
        clientId,
        resourceId: audience,
        createdAt: now,
      },
    });
  }
}
