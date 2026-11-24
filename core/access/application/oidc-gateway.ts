import {
  AuthError,
  AuthErrorCode,
  authorizationCodeBody,
  authorizeUrl,
  createRemoteAccessTokenVerifier,
  discoverOidc,
  endSessionUrl,
  refreshTokenBody,
  requestToken,
  type AccessTokenVerifier,
  type OidcEndpoints,
  type TokenSet,
} from '@loomtiq/auth';

export interface OidcGateway {
  authorizationUrl(input: { state: string; nonce: string; codeChallenge: string }): Promise<string>;
  exchangeCode(input: { code: string; codeVerifier: string }): Promise<TokenSet>;
  refresh(refreshToken: string): Promise<TokenSet>;
  endSessionUrl(idToken: string): Promise<string>;
}

export function createOidcGateway(input: {
  issuer: string;
  clientId: string;
  redirectUri: string;
  audience: string;
  postLogoutRedirectUri: string;
}): OidcGateway {
  const endpoints = lazyEndpoints(input.issuer);
  return {
    async authorizationUrl(request) {
      return authorizeUrl(await endpoints(), {
        clientId: input.clientId,
        redirectUri: input.redirectUri,
        audience: input.audience,
        state: request.state,
        nonce: request.nonce,
        codeChallenge: request.codeChallenge,
      });
    },
    async exchangeCode(request) {
      const discovered = await endpoints();
      const tokens = await requestToken(
        discovered.tokenEndpoint,
        authorizationCodeBody({
          clientId: input.clientId,
          redirectUri: input.redirectUri,
          code: request.code,
          codeVerifier: request.codeVerifier,
          audience: input.audience,
        }),
      );
      if (!tokens.idToken) {
        throw new AuthError(
          AuthErrorCode.providerFailed,
          'The identity provider token response is invalid.',
        );
      }
      return tokens;
    },
    async refresh(refreshToken) {
      const discovered = await endpoints();
      return requestToken(
        discovered.tokenEndpoint,
        refreshTokenBody({
          clientId: input.clientId,
          refreshToken,
          audience: input.audience,
        }),
      );
    },
    async endSessionUrl(idToken) {
      return endSessionUrl(await endpoints(), {
        clientId: input.clientId,
        postLogoutRedirectUri: input.postLogoutRedirectUri,
        idToken,
      });
    },
  };
}

export function createLazyVerifier(input: {
  issuer: string;
  accessAudience: string;
  idTokenAudience: string;
}): AccessTokenVerifier {
  let pending: Promise<AccessTokenVerifier> | null = null;
  const ready = (): Promise<AccessTokenVerifier> => {
    pending ??= discoverOidc(input.issuer)
      .then((discovered) =>
        createRemoteAccessTokenVerifier({
          issuer: discovered.issuer,
          accessAudience: input.accessAudience,
          idTokenAudience: input.idTokenAudience,
        }),
      )
      .catch((error: unknown) => {
        pending = null;
        throw error;
      });
    return pending;
  };
  return {
    async verifyAccessToken(token) {
      return (await ready()).verifyAccessToken(token);
    },
    async verifyIdToken(token, nonce, check) {
      return (await ready()).verifyIdToken(token, nonce, check);
    },
  };
}

function lazyEndpoints(issuer: string): () => Promise<OidcEndpoints> {
  let pending: Promise<OidcEndpoints> | null = null;
  return () => {
    pending ??= discoverOidc(issuer).catch((error: unknown) => {
      pending = null;
      throw error;
    });
    return pending;
  };
}
