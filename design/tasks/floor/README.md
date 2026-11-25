# The floor app, slice 1: the plan

The owner asked on 25 Nov 2026 for the floor app and its sign-in to be planned. The app is decided in [ADR-0005](../../decisions/0005-native-expo-field-app.md) (accepted): a native Expo development build in `products/loomtiq/apps/mobile`, with `platform/mobile-kit` for what every industry needs. Its sign-in is proposed in [ADR-0023](../../decisions/0023-shared-device-sign-in.md). The screens are in the approved screen design: AUTH-04 (floor device sign-in) and the handheld boards (home, receive, put-away, lookup, gate pass, loading, camera, RFID), mapped in [warehouse-ui](../warehouse-ui/README.md).

**Status:** planning. Nothing is queued. Full task files are written when a task becomes ready.

**Where it sits.** The [platform plan](../../platform-plan.md) puts "mobile app v0 (mobile-kit plus inventory flows)" in Phase 3, with the inventory core. This plan assumes the floor lane starts after the platform clean-up, unless the owner moves it (decision F-D5). F00 and the ADR review can run earlier, because they change nothing in `main`.

## 1. What blocks what

| Blocker | What waits | Who clears it |
| --- | --- | --- |
| ~~**ADR-0023** is proposed~~ Accepted 25 Nov (F-D1) | Badge, PIN and device enrolment (F06–F08) and the AUTH-04 screen's behaviour (F09) | The owner and the CTO office (decision F-D1) |
| **The toolchain** isn't chosen: Expo and React Native versions that fit React 19.3.1 and Nx 24.0.1, and Android builds on this machine or in Expo's cloud | Everything from F02 on | F00 (spike), then the owner (F-D2, F-D3) |
| **New dependencies** (Expo, React Native, the Nx plugin, secure storage, SQLite, the camera library) | F02 onward | The owner approves the list F00 produces (F-D3) |
| **The translation catalogue and design tokens live in `platform/ui`** (`runtime:web`); the app can't import them | Every app screen | F01. It runs after T03 (it changes the tokens) and after every `en.ts` change in flight |
| **No `runtime:mobile` tag** in the lint rules (`eslint.config.mjs` knows universal, web and server) | `platform/mobile-kit` and the app | F02 |
| **Idempotent command receipts** (INV-T03, `platform/write`) | The offline command queue (F10) | The inventory backend lane |

## 2. Two lanes

```text
Now (documents and a throw-away spike)     After the platform clean-up, and after F-D1..F-D3
ADR-0023 review (owner, CTO office)        F01 catalogue and tokens to universal packages
F00 spike (scratch branch, never merged)   F02 generator: runtime:mobile, mobile projects
                                           F03 scaffold apps/mobile and platform/mobile-kit
                                           F04 IAM native client (PKCE, secure storage)
                                           F05 app sign-in with employee code + password
                                           ── after ADR-0023 is accepted ──
                                           F06 device enrolment     F07 badge tokens
                                           F08 PIN and badge sign-in endpoint
                                           F09 AUTH-04 screen       F10 offline command queue
```

- **F05 before badges.** The app first signs in the way people already can (employee code and password), so the native client, tokens and sessions are proven before badge and PIN are added.
- The handheld work screens (receive, put-away, lookup) come with the inventory backend, after F10. They are planned then.

## 3. The tasks

| Task | What | Module | Size | Depends on |
| --- | --- | --- | --- | --- |
| F00 | **Spike, never merged.** On a scratch branch: does an Expo development build work in this pnpm workspace without changing `node-linker`? Which Expo SDK fits React 19.3.1, and does `@nx/expo` exist for Nx 24.0.1? Can Metro resolve workspace packages and the `tsconfig.base.json` aliases? Android build locally (Android Studio and SDK) or through EAS? Output: a short report, and an exact dependency list with versions for the owner. Versions are read from the registry, never written from memory | scratch | M | — |
| F01 | Move the translation catalogue (`platform/ui/src/i18n`) and the design tokens into `runtime:universal` packages; `platform/ui` re-exports them, so web code doesn't change | `platform/i18n`, `platform/tokens` (new) | M | A9 (T03) |
| F02 | Generator and lint: a `runtime:mobile` tag (may depend on `runtime:mobile` and `runtime:universal`) and the project shapes for a mobile app and a mobile library | `tools/workspace-plugin`, `eslint.config.mjs` | S | F00 |
| F03 | Scaffold `products/loomtiq/apps/mobile` (Expo development build, Android) and `platform/mobile-kit` (empty), with lint, typecheck and a unit-test target; CI builds the app | `apps/mobile`, `platform/mobile-kit` | M | F02, F-D2, F-D3 |
| F04 | IAM: a native public OIDC client beside the web client (custom-scheme redirect, PKCE, refresh rotation), configured by settings like `IAM_WEB_CLIENT_ID` | `platform/iam` | M | — (can follow F00) |
| F05 | App sign-in with employee code and password through F04's client; tokens in secure storage; sign-out; the minimum-version gate | `platform/mobile-kit`, `apps/mobile` | M | F03, F04 |
| F06 | Device enrolment and revocation: admin endpoints and screen, the device credential, device id on sessions and audit | `platform/iam`, `core/access` (admin screen) | M | ADR-0023 |
| F07 | Badge tokens: issue, revoke, reissue; only the hash stored; the badge's QR payload | `platform/iam` | M | ADR-0023 |
| F08 | PIN set and reset, the badge-and-PIN sign-in, one person per device, and the new policy values (ADR-0023 §9) | `platform/iam` | L, may split | F06, F07 |
| F09 | The AUTH-04 screen: scan a badge (camera), type employee code and PIN, the recent list when the policy allows it, the tenant's languages from configuration, idle sign-out | `platform/mobile-kit`, `apps/mobile` | M | F05, F08 |
| F10 | The offline command queue on SQLite: `commandId`, `deviceId`, per-device sequence, sent in order, rejected commands kept until resolved (ADR-0005 §2, §4); each command records who captured it and is sent under the device credential, checked and audited as the captured-by person's (ADR-0023 §7) | `platform/mobile-kit` | L | F05, INV-T03 |

Not in this slice: NFC card tap (needs the NFC library and devices to test on), Zebra DataWedge set-up (built in `platform/mobile-kit` with the first scanning screen), badge printing (with label printing), offline sign-in (ADR-0023 §6), SSO for office users on the app (ADR-0010).

## 4. Decisions for the owner

**Answered 25 Nov 2026:**

- **F-D1:** ADR-0023 accepted as written.
- **F-D2:** the product targets Android and iOS. **The first version is Android only.** iOS comes later with its own design pass, so it follows the platform's conventions instead of copying the Android screens. Until then, shared code stays platform-neutral (no Android-only API outside `platform/mobile-kit`'s device adapters).
- **F-D3:** builds run on this machine. **Owner action before F03:** install Android Studio (with the Android SDK and an emulator image); F00 lists the exact components. No Expo cloud account.
- **F-D4:** ADR-0010 stays proposed until its own spike.

The original questions:

- **F-D1** Accept ADR-0023 as written, or change it. The choices with the most weight: the badge holds a revocable token, not the employee code (§3); sign-in is online only in the first version (§6); only enrolled devices offer badge and PIN (§1); work captured offline stays its author's, sent under the device credential and checked by the server (§7); the recent list is configurable (§8).
- **F-D2** Android only for the first version, matching the floor's handhelds. iOS later, if a client needs it.
- **F-D3** Where Android builds run: on this machine (install Android Studio and the SDK) or in Expo's cloud (EAS: needs an Expo account, and sends the app's source to Expo's servers). Then approve F00's dependency list.
- **F-D4** ADR-0010 (SSO and SCIM) stays proposed. It is Phase 4 and doesn't block the floor app. Before it is accepted, a spike checks SAML coverage, how `@better-auth/sso` and `@better-auth/scim` work with the oauth-provider plugin and the employee-code login, and version alignment (`better-auth` is 1.7.13 and `@better-auth/oauth-provider` 1.7.12 today).
- **F-D5** When the floor lane starts: after the platform clean-up (this plan's assumption), or earlier, in parallel with the inventory backend.
