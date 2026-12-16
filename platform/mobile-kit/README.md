# platform/mobile-kit

Platform library `@loomtiq/mobile-kit` (`runtime:mobile`). The field sign-in session lives here. Screens do not.

The app passes the issuer, client id, redirect URI and API audience. The kit does not keep those as constants. Tokens are written only to the vault. Overlapping `accessToken()` calls share one refresh. The session does not log or print a token.

`src/device/` is the only place that imports Expo. The app awaits `createSecureTokenVault()` and `createAuthorizationBrowser()` from this entry, then passes them to `createSignInSession`. The session is pure and is unit-tested with fakes. The adapters are checked by hand on the emulator.

```bash
pnpm exec nx test platform-mobile-kit
```

## Glossary

| Term          | Meaning                                                                                                                                                                                                                                                                            |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Session       | The access token and refresh token kept in the vault after the authorization-code exchange.                                                                                                                                                                                        |
| Refresh ahead | A request whose access token expires within `ACCESS_TOKEN_REFRESH_LEAD_MS` (two minutes) refreshes first. Overlapping `accessToken()` calls share one refresh. The rotated refresh token replaces the old one in the vault. A refresh that finishes after sign-out does not write. |
| Revoke        | Sign-out asks the identity provider to invalidate the refresh token, then clears the vault. A failed revoke is reported, and the vault is still cleared.                                                                                                                           |

## Troubleshooting

| Symptom                                   | Cause and fix                                                                                                                                     |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| A request reports `signed out`            | The refresh was refused (`invalid_grant`). The vault is clear. Sign in again.                                                                     |
| Sign-out reports a failed revoke          | The provider did not revoke the refresh token (it was unreachable or refused). The vault is still clear, so the device no longer holds the token. |
| The authorization page skips the password | The request must send `prompt=login`. A shared device would otherwise reuse the previous person's identity-provider cookie.                       |
