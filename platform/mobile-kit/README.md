# platform/mobile-kit

Platform library `@loomtiq/mobile-kit` (`runtime:mobile`). The field sign-in session lives here. Screens do not.

The app passes the issuer, client id, redirect URI and API audience. The kit does not keep those as constants. Tokens are written only to the vault. Overlapping `accessToken()` calls share one refresh. The session does not log or print a token.

`src/device/` is the only place that imports Expo. The app awaits `createSecureTokenVault()` and `createAuthorizationBrowser()` from this entry, then passes them to `createSignInSession`. The session is pure and is unit-tested with fakes. The adapters are checked by hand on the emulator.

Push notifications follow the same split. `src/push/` is pure: `createPushRegistration` takes a `PushPlatform` (permission, native FCM token, token-change and tap listeners) and a `PushStore`, and calls the register and unregister routes of the access module with the signed-in person's access token. `src/device/expo-push.ts` is the only file that imports `expo-notifications`. Without `google-services.json` the device cannot make a token: `start()` reports it and registers nothing. Push never throws into the app.

The camera follows the same split. `src/scan/repeat-guard.ts` is pure: the same code read again within `REPEAT_WINDOW_MS` is reported once. `src/device/barcode-camera.tsx` is the only file that imports `expo-camera`. `BarcodeCamera` asks for permission once, reads QR, Code 128 and DataMatrix, calls `onCode` through the guard, and stops the camera when it unmounts. A refused permission calls `onRefused` and draws no camera. The camera needs a device: check it on the emulator.

```bash
pnpm exec nx test platform-mobile-kit
```

## Glossary

| Term          | Meaning                                                                                                                                                                                                                                                                            |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Session       | The access token and refresh token kept in the vault after the authorization-code exchange.                                                                                                                                                                                        |
| Refresh ahead | A request whose access token expires within `ACCESS_TOKEN_REFRESH_LEAD_MS` (two minutes) refreshes first. Overlapping `accessToken()` calls share one refresh. The rotated refresh token replaces the old one in the vault. A refresh that finishes after sign-out does not write. |
| Install id    | A UUID made once per install and kept in secure storage (`push.installId`). It names this device on the server, so a token that changes replaces the old one.                                                                                                                      |
| Revoke        | Sign-out asks the identity provider to invalidate the refresh token, then clears the vault. A failed revoke is reported, and the vault is still cleared.                                                                                                                           |

## Troubleshooting

| Symptom                                                                   | Cause and fix                                                                                                                                     |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| A request reports `signed out`                                            | The refresh was refused (`invalid_grant`). The vault is clear. Sign in again.                                                                     |
| Sign-out reports a failed revoke                                          | The provider did not revoke the refresh token (it was unreachable or refused). The vault is still clear, so the device no longer holds the token. |
| No push arrives and the log says `Default FirebaseApp is not initialized` | The build has no `google-services.json`. See Push notifications in the field app README.                                                          |
| The authorization page skips the password                                 | The request must send `prompt=login`. A shared device would otherwise reuse the previous person's identity-provider cookie.                       |
| The camera stays blank and `onRefused` was called                         | Camera access was refused and Android will not ask again. Allow Camera for the app in the device settings.                                        |
