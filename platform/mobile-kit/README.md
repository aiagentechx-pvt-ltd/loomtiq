# platform/mobile-kit

Platform library `@loomtiq/mobile-kit` (`runtime:mobile`). The field sign-in session lives here. Screens do not.

The app passes the issuer, client id, redirect URI and API audience. The kit does not keep those as constants. Tokens are written only to the vault. Overlapping `accessToken()` calls share one refresh. The session does not log or print a token.

`src/device/` is the only place that imports Expo. The app awaits `createSecureTokenVault()` and `createAuthorizationBrowser()` from this entry, then passes them to `createSignInSession`. The session is pure and is unit-tested with fakes. The adapters are checked by hand on the emulator.

Push notifications follow the same split. `src/push/` is pure: `createPushRegistration` takes a `PushPlatform` (permission, native FCM token, token-change and tap listeners) and a `PushStore`, and calls the register and unregister routes of the access module with the signed-in person's access token. `src/device/expo-push.ts` is the only file that imports `expo-notifications`. Without `google-services.json` the device cannot make a token: `start()` reports it and registers nothing. Push never throws into the app.

The camera follows the same split. `src/scan/repeat-guard.ts` is pure: the same code read again within `REPEAT_WINDOW_MS` is reported once. `src/device/barcode-camera.tsx` is the only file that imports `expo-camera`. `src/scan/camera-access.ts` is pure too: it decides whether to wait, ask, draw or report a refusal. `BarcodeCamera` asks for permission once per mount, reads QR, Code 128 and DataMatrix, calls `onCode` through the guard, and stops the camera when it unmounts. A refused permission calls `onRefused` once and draws no camera. `onCode` gets the scan's `raw` text (falling back to `data`) so the GS1 group separator (ASCII 29) that INV-FA01 looks for is kept. The camera needs a device: check it on the emulator. The TC4 check must log the character codes of a GS1-128 and a GS1 DataMatrix read to confirm the separator arrives; if it does not, raise it for INV-FA04.

Screens read and send through `createFieldApi({ apiBaseUrl, accessToken, fetchImpl? })` in `src/api/`. It adds a fresh bearer token to every request, unwraps `{ data }` and parses it with the zod schema the caller passes (the kit never imports `@loomtiq/contracts`). Every failure is a `FieldApiError` with a `kind`: `unreachable`, `signed-out` (401), `forbidden` (403), `not-found` (404), `refused` (400, 409 or 422, with `code`, `field` and `fieldMessage`, the message of that field: a 400 puts its sentence there and a general text in `message`) or `failed`. A read has 15 seconds and a command 30 (`READ_TIMEOUT_MS`, `COMMAND_TIMEOUT_MS`), the token and the body included; after that the request is aborted and fails as `unreachable`. A command that failed that way may still have been applied, so send it again with the same `commandId`. `probeApi` calls `GET /health` and answers `online` or `offline`; the app decides when to call it.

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
| A request reports `unreachable`                                           | The fetch threw (no network, or the server is down), or no answer came within the limit. `probeApi` tells whether `/health` answers.              |
| A request reports `failed` and names a path                               | The response was not `{ data }` or did not match the schema the caller passed. The message names the first path that differs.                     |
| The authorization page skips the password                                 | The request must send `prompt=login`. A shared device would otherwise reuse the previous person's identity-provider cookie.                       |
| The camera stays blank and `onRefused` was called                         | The first refusal is reported at once. After a second refusal Android stops asking, so allow Camera for the app in the device settings.           |
