import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  authorizationCodeBody,
  authorizeUrl,
  discoverOidc,
  endSessionUrl,
  refreshTokenBody,
  requestToken,
  type OidcEndpoints,
} from '../src/oidc';
import { AuthErrorCode } from '../src/errors';

const endpoints: OidcEndpoints = {
  issuer: 'http://iam.test/api/auth',
  authorizationEndpoint: 'http://iam.test/api/auth/authorize',
  tokenEndpoint: 'http://iam.test/api/auth/token',
  endSessionEndpoint: 'http://iam.test/api/auth/end-session',
  jwksUri: 'http://iam.test/api/auth/jwks',
};

describe('OIDC requests', () => {
  it('sends resource and PKCE S256 on the authorize redirect', () => {
    const url = new URL(
      authorizeUrl(endpoints, {
        clientId: 'loomtiq-web',
        redirectUri: 'http://localhost:4200/auth/callback',
        audience: 'http://localhost:3000',
        state: 'state-1',
        nonce: 'nonce-1',
        codeChallenge: 'challenge',
      }),
    );
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('client_id')).toBe('loomtiq-web');
    expect(url.searchParams.get('scope')).toBe('openid offline_access');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('prompt')).toBe('login');
    expect(url.searchParams.get('code_challenge')).toBe('challenge');
    expect(url.searchParams.get('resource')).toBe('http://localhost:3000');
    expect(url.searchParams.get('client_secret')).toBeNull();
  });

  it('sends resource and no client secret on both token grants', () => {
    const code = authorizationCodeBody({
      clientId: 'loomtiq-web',
      redirectUri: 'http://localhost:4200/auth/callback',
      code: 'code-1',
      codeVerifier: 'verifier',
      audience: 'http://localhost:3000',
    });
    expect(code.get('grant_type')).toBe('authorization_code');
    expect(code.get('resource')).toBe('http://localhost:3000');
    expect(code.get('code_verifier')).toBe('verifier');
    expect(code.get('client_secret')).toBeNull();

    const refresh = refreshTokenBody({
      clientId: 'loomtiq-web',
      refreshToken: 'refresh-1',
      audience: 'http://localhost:3000',
    });
    expect(refresh.get('grant_type')).toBe('refresh_token');
    expect(refresh.get('resource')).toBe('http://localhost:3000');
    expect(refresh.get('client_secret')).toBeNull();
  });

  it('puts the id token on the end-session redirect', () => {
    const url = new URL(
      endSessionUrl(endpoints, {
        clientId: 'loomtiq-web',
        postLogoutRedirectUri: 'http://localhost:4200/',
        idToken: 'id-token',
      }),
    );
    expect(url.pathname).toBe('/api/auth/end-session');
    expect(url.searchParams.get('id_token_hint')).toBe('id-token');
    expect(url.searchParams.get('post_logout_redirect_uri')).toBe('http://localhost:4200/');
  });

  it('posts resource to the token endpoint and maps invalid_grant', async () => {
    const bodies: string[] = [];
    const server = await listen((req, res) => {
      if (req.url?.includes('openid-configuration')) {
        res.end(
          JSON.stringify({
            issuer: `http://127.0.0.1:${portOf(server)}/api/auth`,
            authorization_endpoint: `http://127.0.0.1:${portOf(server)}/authorize`,
            token_endpoint: `http://127.0.0.1:${portOf(server)}/token`,
            end_session_endpoint: `http://127.0.0.1:${portOf(server)}/end`,
            jwks_uri: `http://127.0.0.1:${portOf(server)}/jwks`,
          }),
        );
        return;
      }
      let raw = '';
      req.on('data', (chunk: Buffer) => {
        raw += chunk.toString();
      });
      req.on('end', () => {
        bodies.push(raw);
        if (raw.includes('refresh-bad')) {
          res.statusCode = 400;
          res.end(JSON.stringify({ error: 'invalid_grant' }));
          return;
        }
        res.end(
          JSON.stringify({
            access_token: 'access',
            refresh_token: 'refresh-next',
            id_token: 'id',
            expires_in: 900,
            token_type: 'bearer',
          }),
        );
      });
    });
    const port = portOf(server);
    const discovered = await discoverOidc(`http://127.0.0.1:${port}/api/auth`);
    expect(discovered.tokenEndpoint).toBe(`http://127.0.0.1:${port}/token`);
    const tokens = await requestToken(
      discovered.tokenEndpoint,
      authorizationCodeBody({
        clientId: 'loomtiq-web',
        redirectUri: 'http://localhost:4200/auth/callback',
        code: 'code-1',
        codeVerifier: 'verifier',
        audience: 'http://localhost:3000',
      }),
    );
    expect(tokens.refreshToken).toBe('refresh-next');
    expect(bodies[0]).toContain('resource=http%3A%2F%2Flocalhost%3A3000');
    expect(bodies[0]).not.toContain('client_secret');
    await expect(
      requestToken(
        discovered.tokenEndpoint,
        refreshTokenBody({
          clientId: 'loomtiq-web',
          refreshToken: 'refresh-bad',
          audience: 'http://localhost:3000',
        }),
      ),
    ).rejects.toMatchObject({ code: AuthErrorCode.sessionEnded });
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
  });
});

function portOf(server: Server): number {
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('test server has no port');
  }
  return address.port;
}

function listen(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<Server> {
  return new Promise((resolve) => {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1', () => resolve(server));
  });
}
