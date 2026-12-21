import { nativeRefreshToken } from './refresh-grace.js';

describe('which token requests get the refresh reuse window', () => {
  const nativeClientId = 'loomtiq-field';
  const refresh = {
    path: '/oauth2/token',
    body: { grant_type: 'refresh_token', client_id: nativeClientId, refresh_token: 'token' },
    contentType: 'application/x-www-form-urlencoded',
    authorization: null,
  };

  it('#901 TC1 a token request that names the native client gets it', () => {
    expect(nativeRefreshToken(refresh, nativeClientId)).toBe('token');
    const contentType = 'Application/X-WWW-Form-Urlencoded ; charset=UTF-8';
    expect(nativeRefreshToken({ ...refresh, contentType }, nativeClientId)).toBe('token');
  });

  it.each([
    ['another client', { ...refresh, body: { ...refresh.body, client_id: 'loomtiq-web' } }],
    ['no client', { ...refresh, body: { grant_type: 'refresh_token' } }],
    ['no body', { ...refresh, body: undefined }],
    [
      'the client twice',
      { ...refresh, body: { ...refresh.body, client_id: [nativeClientId, 'x'] } },
    ],
    ['an Authorization header', { ...refresh, authorization: 'Basic bG9vbXRpcS13ZWI6eA==' }],
    ['a client assertion', { ...refresh, body: { ...refresh.body, client_assertion: 'jwt' } }],
    [
      'a content type that is read as JSON and as a form',
      { ...refresh, contentType: 'application/json, application/x-www-form-urlencoded' },
    ],
    ['a JSON body', { ...refresh, contentType: 'application/json' }],
    ['no content type', { ...refresh, contentType: null }],
    [
      'an authorization code',
      { ...refresh, body: { ...refresh.body, grant_type: 'authorization_code' } },
    ],
    ['another endpoint', { ...refresh, path: '/oauth2/revoke' }],
  ])('#901 TC3 a request with %s stays strict', (_name, request) => {
    expect(nativeRefreshToken(request, nativeClientId)).toBeNull();
  });
});
