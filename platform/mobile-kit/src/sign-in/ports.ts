/** The access token, the refresh token, and when the access token expires. Nothing else keeps them. */
export interface StoredSession {
  accessToken: string;
  refreshToken: string;
  /** UTC instant, ISO-8601. */
  accessExpiresAt: string;
}

/** The only store a sign-in session writes tokens to. */
export interface TokenVault {
  read(): Promise<StoredSession | null>;
  write(session: StoredSession): Promise<void>;
  clear(): Promise<void>;
}

/** Random values for one authorization request. The device adapter creates them. */
export interface AuthorizationSecrets {
  codeVerifier: string;
  codeChallenge: string;
  state: string;
  nonce: string;
}

/** The code and state on the redirect back from the identity provider. */
export interface AuthorizationRedirect {
  code: string;
  state: string;
}

/** Makes the random values for one authorization request. */
export interface AuthorizationSecretsSource {
  createSecrets(): Promise<AuthorizationSecrets>;
}

/**
 * Opens the identity provider. The session builds the authorization URL;
 * the adapter does not add parameters.
 */
export interface AuthorizationBrowser extends AuthorizationSecretsSource {
  open(authorizationUrl: string, redirectUri: string): Promise<AuthorizationRedirect>;
}

/** What an enrolled device sends to prove itself. It outlives a person's sign-in. */
export interface DeviceCredential {
  deviceId: string;
  secret: string;
}

/** The only store the device credential is written to. */
export interface DeviceCredentialStore {
  read(): Promise<DeviceCredential | null>;
  write(credential: DeviceCredential): Promise<void>;
  clear(): Promise<void>;
}
