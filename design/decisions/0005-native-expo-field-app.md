# ADR-0005: A native Expo field app in the monorepo, with a shared mobile kit

| | |
| --- | --- |
| Status | Accepted by the owner, 24 Nov 2026 |
| Supersedes | The earlier choice of PWA scan screens with keyboard-wedge scanners only and no camera |
| Follows | [Technical plan](../technical-plan.md) D24 |

## Context

The floor uses Zebra handhelds. They need DataWedge set-up, a scanner input buffer and camera scanning. Weak Wi-Fi means a handheld app needs an offline queue and idempotent commands, and a token kept in secure storage, not in plain storage. An earlier design chose PWA scan screens with keyboard-wedge scanners only and no camera. The platform design chose an Expo app that is offline-first.

## Decision

1. The product has **`products/loomtiq/apps/mobile`**, an Expo **development build** (not Expo Go), in the same workspace and CI.
2. **`platform/mobile-kit`** (`runtime:mobile`) holds what every industry needs:
   - Zebra DataWedge profile set-up and the scanner input buffer;
   - the camera fallback (`expo-camera`, from Expo's own package set; amended 25 Nov 2026, D22: the library first named here needs native packages outside that set);
   - validators per barcode type;
   - an **offline command queue on SQLite**, where every command carries a UUIDv7 `commandId`, the `deviceId` and a per-device `sequence`. The queue is sent strictly in order ([ADR-0008](0008-idempotent-commands.md));
   - **leased identifier ranges** for labels printed offline (bundle, carton and handling-unit codes), from a new leased-range template type in `platform/numbering`. Leased ranges are explicitly not gapless: an unused range is released or written off. Legal document numbers stay gapless and are issued only by the server;
   - retry with backoff;
   - the stale-working-day check;
   - the minimum-version gate;
   - sign-in through `platform/iam` with PKCE and a native client, tokens in secure storage;
   - shared-device badge and PIN sign-in.
3. The app shares only `runtime:universal` code with web and API: contracts, decimal and quantity, the translation catalogue, the design tokens and the generated API client.
4. **Conflicts are never merged silently.** A command rejected at sync stays on the device with its structured error until a user resolves it.

## Consequences

- IAM gets a native public client (custom-scheme redirect, PKCE, refresh rotation). Today there is only a web client.
- The translation catalogue and design tokens move out of `platform/ui` into universal packages first (technical plan D24 notes this).
- Each client's current handheld app is maintained, not extended, until the client cuts over.

## Alternatives

| Option | Why not |
| --- | --- |
| PWA scan screens | Loses DataWedge integration and reliable background sync on rugged devices. The floor already uses native Zebra features. |
| Keep the field app in its own repository | Contracts and validators would drift from the API. No shared CI. |
