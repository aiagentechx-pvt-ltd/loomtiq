import { issuerUrl } from '../src/sign-in/issuer-url';
import { SignInError, createSignInSession } from '../src/sign-in/session';
import type { AuthorizationBrowser, TokenVault } from '../src/sign-in/ports';

const vault: TokenVault = {
  read: () => Promise.resolve(null),
  write: () => Promise.resolve(),
  clear: () => Promise.resolve(),
};
const browser: AuthorizationBrowser = {
  createSecrets: () => Promise.reject(new Error('not used')),
  open: () => Promise.reject(new Error('not used')),
};

function sessionWithIssuer(issuer: string): unknown {
  return createSignInSession({
    settings: {
      issuer,
      clientId: 'loomtiq-field',
      redirectUri: 'com.loomtiq.field:/oauth/callback',
      audience: 'https://api.example',
    },
    vault,
    browser,
  });
}

describe('sign-in issuer setting', () => {
  it('#996 TC1 accepts an https issuer', () => {
    expect(issuerUrl.safeParse('https://iam.example/api/auth').success).toBe(true);
  });

  it('#996 TC2 refuses a plain http issuer on another host', () => {
    expect(issuerUrl.safeParse('http://iam.example/api/auth').success).toBe(false);
  });

  it('#996 TC3 accepts plain http on the development hosts', () => {
    expect(issuerUrl.safeParse('http://localhost:4000').success).toBe(true);
    expect(issuerUrl.safeParse('http://10.0.2.2:4000').success).toBe(true);
    expect(issuerUrl.safeParse('http://127.0.0.1:4000').success).toBe(true);
  });

  it('#996 TC4 refuses a development host that only starts or ends like one', () => {
    expect(issuerUrl.safeParse('http://localhost.evil.example').success).toBe(false);
    expect(issuerUrl.safeParse('http://user:secret@iam.example').success).toBe(false);
  });

  it('#996 TC5 names the issuer setting and never echoes the value when settings load', () => {
    expect.assertions(3);
    try {
      sessionWithIssuer('http://user:secret@iam.example');
    } catch (error) {
      expect(error).toBeInstanceOf(SignInError);
      expect(String(error)).toContain('issuer');
      expect(String(error)).not.toContain('secret');
    }
  });

  it('#996 TC6 still loads settings with an https issuer', () => {
    expect(() => sessionWithIssuer('https://iam.example/api/auth')).not.toThrow();
  });
});
