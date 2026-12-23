# Field app

Expo development build for Android. It opens on a sign-in launcher laid out as `design/screens/AUTH-Floor.dc.html`: status strip, brand header, language row, then a bottom button that starts the password route (it opens IAM's page for employee code and password). On an enrolled device the badge card reads a badge (see Badge scan below) and tiles show the people who signed in there lately (see PIN below); elsewhere both are turned off with their reason. The tap-card row is a slot drawn turned off until its feature exists. A saved session survives an app restart; a refused refresh returns to the launcher. After `EXPO_PUBLIC_IDLE_MINUTES` with no touch, or a return from the background past that time, push stops, the session clears and the launcher says "Signed out after {minutes} min idle"; it is a client timer, not a security control. Once signed in, the home is laid out as `design/screens/MOB-Home.dc.html` (see Home below).

The language row switches between English, বাংলা, हिन्दी, தமிழ் and සිංහල. The choice is kept on the device in `expo-secure-store` (key `language.locale`) and read at start-up. Start-up loads Nunito and the four Noto Sans families with `expo-font` (`src/language/field-fonts.ts`) and draws nothing until they are loaded; a font that fails to load falls back to the system font. The four translations are machine-drafted and need native review (see `platform/i18n/README.md`).

## Connection

The status strip on the launcher and on every screen says Online or Offline from real checks (`src/connection/use-connection.ts`). The app asks `GET {EXPO_PUBLIC_API_BASE_URL}/health` at start, every 30 seconds (`CONNECTION_CHECK_SECONDS`) and whenever the app returns to the foreground; only a 200 within 5 seconds is Online. Until the first answer the strip says Offline. A screen's API call that cannot reach the server turns the strip Offline at once, and any call that succeeds turns it Online. Screens make those calls through `useFieldApi()` (`src/api/field-api-context.tsx`), which builds the `@loomtiq/mobile-kit` client from the settings and the session. The "synced" word and the offline queue count stay off until the offline queue exists.

## Settings

`app.config.ts` puts the settings in the Expo config `extra`, and `src/settings.ts` checks them with zod at start-up. A missing or invalid one shows a start-up error screen that names it.

| Setting                             | Source                                                                                                      |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `EXPO_PUBLIC_IAM_ISSUER`            | Environment, at bundle time. IAM's issuer URL.                                                              |
| `EXPO_PUBLIC_IAM_NATIVE_CLIENT_ID`  | Environment. Equals IAM's `IAM_NATIVE_CLIENT_ID`.                                                           |
| `iamRedirectUri` in `app.config.ts` | `com.loomtiq.field:/oauth/callback`, built from the scheme. Must be listed in `IAM_NATIVE_REDIRECT_URIS`.   |
| `EXPO_PUBLIC_IAM_API_AUDIENCE`      | Environment. Equals IAM's `IAM_API_AUDIENCE`.                                                               |
| `EXPO_PUBLIC_UNIT_CODE`             | Environment. The unit this device serves, such as `P03`. Shown in the status strip and header.              |
| `EXPO_PUBLIC_GATE_NAME`             | Environment. The gate this device sits at, such as `Main gate`. Shown in the header.                        |
| `EXPO_PUBLIC_IDLE_MINUTES`          | Environment. Whole minutes, above zero. Shown in the shared-device line; no touch this long signs out soon. |
| `EXPO_PUBLIC_API_BASE_URL`          | Environment. The API origin the app registers its push token with, such as `http://10.0.2.2:3000`.          |

## Enrolment

A shared handheld is enrolled once: an administrator makes a device code in the web app, and a person scans or types it here. On a device that is not enrolled the launcher shows "Enrol this device" (`src/enrolment/enrol-device.tsx`). The code is checked with `POST {issuer}/floor/device` first and stored only when the service accepts it, in secure storage on the device, so the device is still enrolled after a restart. The screen then shows the place the device is kept at. The code is never logged and never shown after it is entered; leaving the screen while it is checked stores nothing.

`src/enrolment/use-floor-device.ts` holds the enrolment. The launcher reads it from the service each time it shows, and again when the network is back after a read that failed:

| What the launcher finds                                   | What it shows                                                         |
| --------------------------------------------------------- | --------------------------------------------------------------------- |
| No device code stored                                     | "Enrol this device"                                                   |
| The service refuses the stored code (revoked or replaced) | "This device is no longer enrolled" and the enrol button              |
| Secure storage cannot be read                             | "The saved device code could not be read" and the button              |
| No answer yet since the app started                       | "The sign-in settings of this device could not be read" and Try again |
| No answer, after an earlier good one                      | Nothing new: the last good answer stays                               |

The unit, gate and idle minutes still come from the build settings above, not from the enrolment.

## Badge scan

`src/sign-in/badge-scan-card.tsx` is the "Scan your ID badge" card. The camera (QR only) or a hand scanner reads the badge, and the card hands on who it names, once, for the PIN step. The launcher shows it on an enrolled device, and turned off with its reason elsewhere and while the password page is open. `src/sign-in/badge-code.ts` decides what a code is:

| Code                                     | What happens                                                                                                                                                                                                         |
| ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Starts with `lq1.` and is well formed    | An issued badge. The whole code is a secret: it is never shown or logged.                                                                                                                                            |
| Has the shape of an employee code        | The person with that employee code, where the device's policy takes employee codes. Elsewhere the card says to ask the supervisor. A bin or roll label can have this shape too; the sign-in service then refuses it. |
| Anything else, also a broken `lq1.` code | Ignored without a word, so a stranger learns nothing from the screen.                                                                                                                                                |

With the camera refused, the card says so and the hand scanner still works.

## PIN

After a badge the PIN step (`src/sign-in/pin-step.tsx`) takes the PIN, with the length the device's policy asks for, and signs in. `src/sign-in/floor-sign-in.ts` makes the calls: it first ends a session that was left on the device, with its push, then signs in, then shows the home. The scanned code is never shown there. While a call runs there is no way back, because a late success would sign the person in.

The sign-in service gives one answer for a wrong badge, a wrong PIN, a used-up temporary PIN, too many wrong tries and a revoked device, so the step shows one neutral message. After that answer the app also reads the device again: a revoked one goes back to the launcher, which says so.

`src/sign-in/recent-people.tsx` draws the "Recent on this device" tiles. Pressing one opens the PIN step for that person, with their name on it. The sign-in service keeps the list and cuts it to the number in the policy; the app draws what it gets, adds no role and stores nothing. With the list switched off, or nobody on it, neither tiles nor heading show.

After a temporary PIN the person sets their own (`src/sign-in/set-pin-step.tsx`): entered twice, then sent. The temporary PIN is used up by then, so leaving asks first. The ticket for it lasts 15 minutes. If no clear answer comes, the step says that the PIN may be set and to sign in with it.

## Home

`src/home/home.tsx` draws `MOB-Home`: the greeting with the person's name (`GET /auth/context`, `employee.name`; until it answers, or if it fails, the employee code from the access token's `login_id` claim), the gate under it, the queue card, the gate pass inbox button, Receive, Putaway, Stock lookup, RFID sweep, the "Scan anything" card and the scan dock. The menu button (first in the header) opens a sheet over the screen with the employee code and Sign out; sign-out still stops push before it clears the session. Role and shift are not drawn: nothing provides them. A failed scan says "Needs the network" only when the server was unreachable, "You may not look up stock" on a refusal of rights, and "The scan could not be checked" otherwise. The status strip clock changes on the minute.

Turned off, each with its reason: the queue card and the inbox button ("Comes with the gate pass inbox"), the notifications button (no inbox), RFID sweep ("No hardware chosen yet"), and any shortcut whose screen is not built ("Not built yet"; it turns on by itself when the route gets a screen in `src/navigation/routes.ts`).

A scan calls `GET /v1/inventory/scan?scanned=...`, then vibrates, then acts (`src/scan/scan-route.ts`): one match opens the lookup route with that reference (a unit, place, variant or lot, each with the code and item the scan found); none shows "Nothing matches {code}"; several are listed to pick from. Offline, the scan is refused with "Needs the network" and no call is made.

## Stock lookup

`src/lookup/lookup-screen.tsx` draws `MOB-Lookup` for a scanned handling unit (`src/lookup/unit-card.tsx` is the card). It reads `GET /v1/inventory/handling-units/{id}`: the code, a status tag (the most restrictive status among the unit's stock lines: blocked, damaged, quality hold, else available), the item and variant, the lot and its attributes, the unit's attributes (the attribute `code` is the label, the value and its unit the value), and the place `code`. When the unit's lines differ in item, variant or lot, each line is listed with its lot and quantity and no lot cell is drawn. A unit that holds only other units shows how many; "This unit holds nothing" is for a unit with neither stock nor units. Scanning in the dock replaces the card. A scanned place shows its path and the stock lines directly in it, not in places inside it (`GET /v1/inventory/stock?locationId=`); a variant shows its code, the item with the variant label (read from its first stock line, so absent when it has no stock) and its stock lines (`variantId=`). Each line is one text of item (or lot and place for a variant), lot, handling unit code when it has one, quantity and unit, with a status tag in the unit card's words and tones, so a long item name wraps and never pushes the tag off the screen. Only the first `pageSizeDefault` lines are read, and when there are more the card says so above the list. A read belongs to one scan round: a newer scan shows loading in the same render, and an older reply that arrives late is dropped. A lot shows its code and item, and its stock list is turned off ("Stock by lot is not shown yet": the stock read has no lot filter). A unit nothing matches says "Nothing matches {code}", and the dock stays ready.

History shows the last three ledger rows (`GET /v1/inventory/ledger?stockKeyId=...&pageSize=3`, newest first) when the unit holds exactly one stock key, each as movement type, the source document code (else the place it went to), and its business date written as `20 Nov 2026`. With none or several stock keys it is turned off with its reason, and a 403 says "You may not see stock history".

Turned off, each with its reason: Move to bin, Put on hold, Print label, Report issue, and the inspection score ("Inspection score is not shown here yet"). The scan handling and the dock are shared with Home (`src/scan/scan-handling.tsx`).

## Putaway

`src/putaway/putaway-screen.tsx` draws `MOB-Putaway` for the handling units in the released bucket of the put-away queue (`GET /v1/inventory/put-away-queue?bucket=released`). The queue is paged, so the screen reads every page (`nextPageToken`) and the title is "Putaway · {position} of {count of handling-unit rows}"; while the queue loads, is empty or failed to load the title is just "Putaway". Loose stock lines are skipped and counted in a line ("1 loose line" or "{n} loose lines: put away on the web"). The "Take" card shows the unit's code, its pack type, the units inside it (the row's `unitCount` counts the outer unit itself, so it is shown minus one, as the web's put-away table does), and the first item and lot.

`src/putaway/putaway-steps.ts` holds the steps as pure state: scan the unit, scan the bin, confirm. A scan calls `GET /v1/inventory/scan`; step 1 accepts it only when it names the unit in "Take", and step 2 only when it matches exactly one place. A refusal vibrates, says why and keeps the step. The scan field's hint follows the step. A bin label must hold the bin's full path (for example `Fabric store/F-B07-03`): the server finds a place by its path, because a bin code is unique only under its parent.

Confirm sends one `POST /v1/inventory/movements/put-away-handling-units` with the line `{handlingUnitId, toLocationId}`, the working context's `businessDate` and a UUIDv7 `commandId`. The working context is read again with every queue read and when the connection returns, so a shift that crosses the branch's midnight posts the new date. Until it answers, Confirm is off ("Reading your branch date"); when it cannot be read, Confirm is off with that reason and Try again reads it again; with no branch date it is off with its own reason, never using the device's date. While a POST runs, Confirm and Skip are off with "Sending the put-away" and a scan is refused with the same words; nothing is sent or read. A scan answer still on its way when Confirm is pressed is dropped, so the bin shown is the bin sent.

A 409 or 422 shows the server's refusal text; a 400 shows the sentence of its first field. The steps stay, and a new bin is a new intent with a new `commandId`. A 403 says the person may not put stock away, and a 401 says to sign in again; neither judges the put-away, so a unit that was locked stays locked. Anything else (no network, a 500, a reply that is not the put-away result) leaves the outcome unknown: the screen says so and that sending again is safe. The bin and unit are then locked, and Confirm sends the same body again, with the same `commandId` and the date it first had, until the server answers. The lock is kept while the screen stays open, through Skip and a new read of the queue, and ends when the unit leaves the queue. After leaving the screen the server still refuses a second move of a unit that has gone.

"Skip this unit" is there whenever a unit is shown and nothing is being sent. It clears the notice and the steps and reads the queue again, so a unit somebody else moved leaves the list and the count. The round starts again at the first unit only when every unit now in the queue has been skipped. After success the queue is read again and the next unit is shown. A queue that cannot be read offers Try again and is read again by itself when the connection returns.

The "Put it in" card shows the suggested bin (`use-suggestion.ts`, `GET /v1/inventory/put-away-suggestions?handlingUnitIds=`): its place code, then the zone and the reasons the server gave as one line. Aisle · rack and level · slot are drawn with a dash: the suggestion carries no such parts. The card keeps the plain outline until a bin is scanned. With no place to offer it says why (no zone takes the status, every place full, nothing free); an unreadable suggestion says so and manual scanning stays. Offline nothing is read and the card says the suggestion needs the network; it is read again when the connection returns, and a late answer of an older read is dropped. A scanned bin other than the suggested place shows "Different from the suggested bin {path}" and vibrates, and Confirm stays on: the server judges the zone, and its `place_zone_mismatch` text shows with the unit left unlocked. "Bin full — suggest another" reads again with `without` holding the bins turned down (at most `placeRuleLimits.withoutMax`). The subtitle "Urgent for ..." has no source and is not drawn.

```bash
pnpm exec nx run mobile:lint
pnpm exec nx run mobile:typecheck
pnpm exec nx run mobile:test
pnpm exec nx run mobile:build
pnpm exec nx run mobile:run-android
```

`build` is `expo export --platform android`. It bundles for CI and does not run Gradle. `run-android` is for this machine: the target sets `JAVA_HOME` to `C:\Program Files\Eclipse Adoptium\jdk-17.0.17.10-hotspot` for its own process, writes the Android SDK licence, and runs `expo run:android`.

The redirect scheme is `com.loomtiq.field`, the same custom scheme as `com.loomtiq.field:/oauth/callback`.

## Receive

`src/receive/delivery-picker.tsx` draws the first step of Receive: the deliveries being unloaded. It reads `GET /v1/purchasing/inbound-board?stage=unloading` at the largest page size the contract allows and follows `nextPageToken` until it is null, so every unloading delivery is listed. The person needs the permission `purchasing.expected-receipt.view`; without it the card says "You may not see deliveries".

Each delivery is a card in the board's order: the supplier document reference (the goods receipt number when there is none), then the vehicle and the supplier. The vehicle is the one on the expected receipt (the board row's `vehicleRef`); a vehicle typed only on the goods receipt shows in the unloading header, not on the picker. A tap pushes `{ name: 'receiving', goodsReceiptId }`, which opens the unloading screen below. A delivery that has no goods receipt yet is turned off and says so. A gate arrival may not be unloading yet: a delivery appears here only once unloading has started.

States: loading; the list with a Refresh button; "Nothing is being unloaded" with a Refresh button; and a failed card with Try again. The list is read again by Refresh, Try again, a gate.arrivals tap on the open picker, and, after a "Needs the network" failure, when the connection returns. An answer to an older read is dropped, so a slow reply never replaces a newer list.

## Unloading

`src/receive/receive-screen.tsx` draws `MOB-Receive` for the route `{ name: 'receiving', goodsReceiptId }`. It reads three things: the goods receipt (`GET /v1/purchasing/goods-receipts/{id}`), its declared packages (`.../{id}/packages`) and the pack's package types (`GET /v1/purchasing/package-types`). An older read's late answer is dropped (`src/lookup/use-read.ts`). A failed read says why: no network, a sign-in that ended, no right, not found, or "could not be loaded". "You may not see deliveries" is said only when the receipt read itself was refused (403); a refused packages read says "could not be loaded". The package types are only names: when that read fails (403, 500, anything) the screen still draws and a type shows by its key. Try again reads all three again, and when the connection returns after a network failure the delivery is read again by itself.

The header is the delivery's supplier document reference (the receipt number when there is none), the vehicle and the clock. The clock is `workedSeconds` plus the stretch since `runningSince` (`src/receive/unloading-clock.ts`, `use-worked-clock.ts`). It is worked out when the unloading starts to run (a resume shows the stretch already run at once) and on each whole second of the stretch. `runningSince` is the server's time and the stretch is measured on the device clock, because the receipt carries no server time. A device clock that is behind stands still at `workedSeconds` until it catches up with the server's time, and one that is ahead shows more time than was worked. A paused or finished unloading shows `workedSeconds` and does not tick.

Pause and Resume are the header's button, a glyph as the mockup draws it ("II", or a triangle for resume; `FloorFrame`'s `trailing.glyph`). They send `POST /v1/purchasing/goods-receipts/{id}/unloading` with `action`, a UUIDv7 `commandId` and, for a pause, a reason. The command has no business date. A pause asks for its reason in a card in the content, which closes by itself when the unloading state changes: one of three fixed reasons (break, waiting for the dock, equipment problem), sent with one press, or "Other", which opens a text field. A fixed reason is stored on a permanent event read by people in other languages, so what is sent is always its English catalogue text, whatever language the screen is in. A typed reason (`use-typed-reason.ts`) is sent as written, 1 to 200 characters without the spaces around it; a blank one is not sent and the field says why. What is typed is kept while the button is off for a moment (offline, or the receipt is being read again), and goes when the pause is asked for again. Enter in the field sends nothing, because a scanner types Enter after its code. When the text field goes, the scan field takes the focus back, so the next scan is read.

When the button is off, its reason is a line in the content: sending (including until the receipt has been read again after the answer, so the button never offers the action just done), "the delivery shown may be old" (the re-read failed), offline ("Needs the network"), or a delivery not under way (not started, or completed). A refusal shows the server's sentence and frees the command: the server refuses an action that does not fit the state with a 400 `WRITE-001` whose first field holds the sentence (409 and 422 are read the same way). A 401 or 403 says why and does not judge the command. Anything else (no network, a 500, a 404, a reply that is not the result) leaves the outcome unknown: the screen keeps the command while it is open, by goods receipt, as put-away keeps its own, and the button then reads "Send the pause again" (or resume) and sends the same body with the same `commandId` until the server judges it. After a judged answer the receipt is read again. If that read fails, the receipt shown stays (its scan card, its progress), a notice says the action was saved (or, after a refusal, only that the delivery could not be read again) and Try again reads the receipt again; until then Pause and Resume are off. The shared outcomes are in `src/commands/send-failure.ts`, used by put-away too.

Progress is one line per package type, labelled with the type's name in the pack ("{type} scanned"): the units on the receipt's lines of that type, every one counted, against the packages declared that are kept in handling units (a package of an item that is not kept in units never gets a unit, so it would hold the line below its total for good), as "74 / 120" and a bar. A type received and never declared has its own line ("3 / 0"), and a receipt with no declared packages still shows the units received. When more came than was declared the line says "N more than declared" and has no bar, because the kit's bar speaks "120 of 120" for any count above the total and would not agree with the written counts. A scan matches a declared package by its `packageCode`, then by its supplier `label`, ignoring case and outer spaces as the server does for codes (no network call); it shows its quantity, declared gross weight and "lot" with the lot code. Any other code says "not on this delivery" and vibrates as refused. A declared package of an item that is not kept in handling units (`keptInUnits` false on the packages read; the server refuses its scan with `item_not_kept_in_units`) is refused on the screen before anything is sent, naming its package code; before the first scan a line under the header names those packages by their supplier label, else their package code, at most three, then "and N more". The declared packages are read again with the receipt (after a pause, a resume or any answered send) and the last rows stay on show meanwhile, so the line goes when a supervisor turns tracking on; a failed re-read keeps the rows already shown. GS1 strings are not read here: a scanned GS1 string finds nothing.

Recording onto pallets (`use-receive-scans.ts`, `use-scan-sends.ts`, `receive-pallets.ts`): a scan that finds a declared package is recorded on the pallet in hand with `POST .../received-units`: its `packageId`, the pallet code and type, the branch date from `GET /auth/context` (read again with every re-read of the receipt, as put-away does), `attributes` empty (measured values are a follow-up) and a UUIDv7 `commandId`. The "Current pallet" row shows the pallet code and its unit count (the receipt's units and pallets, `GET .../received-units`, read again after every answer; the contract has no capacity, so there is no "18 / 24"). Take another pallet puts the pallet down: the next scan is a pallet label. With no pallet in hand a package scan is not recorded and the screen asks for a pallet label; any other code is then the label of a pallet. A label that is a pallet already on the receipt takes it up again with its own type (a closed one shows the server's sentence); a new label takes the one type that may hold a package type declared on this delivery, or asks which when the pack has several (`mayContain` of the package types). A package whose type the pallet in hand may not hold is refused on the screen before anything is sent. Close pallet asks first, then sends `POST .../pallets/close`; it is off for a pallet with no unit on it, and after it the pallet is put down.

One send at a time: a scan that arrives while one is being sent, or while one has no answer yet, is refused with its reason and the refused vibration, never queued, so no unit is lost in silence or sent twice. A send with no answer (no network, a 500, a reply that breaks the contract) keeps its body and `commandId` while the screen is open and "Send the scan again" sends it as it was; a 401 or 403 does not free it. A refusal shows the server's sentence and frees the scan; the pallet in hand stays, except after `pallet_closed`, which puts it down. Recording is off, with its reason, when the package types are still being read or could not be read (Try again reads them again), the pack's package types carry no `mayContain`, no declared type fits a pallet, the receipt is not a draft, the units are not read yet or could not be read (Try again), the branch date is loading, unreadable (Try again) or not set, or the device is offline. A scan then only finds the package, as before; with a pallet in hand a package scan is refused with the reason and the refused vibration, as put-away does offline. The check for a send on its way or with no answer comes first, so a send that turns the app offline still holds the next scan. A send that ends in anything but a recorded unit or a closed pallet gives the refused vibration, and a notice about a scan refused meanwhile goes when the send ends. The pallet's unit count is the one the server answered with until a newer read of the receipt arrives. A pallet label longer than the contract allows is refused when scanned. Taking up an open pallet clears a pending question about the type of a new one. After `pallet_closed` or `pallet_already_closed` the pallet is put down.

Turned off, each with its reason: Flag issue, the variance card and the inspection-pick card.

Deviations from `MOB-Receive.dc.html`: the pallet tag shows the unit count only, with no capacity; the result card says "{package} → {pallet}" on one line with the package code not bold, and the pallet row "Current pallet {code}" is one line too (the kit has no inline bold), with no tick; its values line has no cloth width (no read carries it); the variance card is a plain card with a grey "Flagged" tag, not a live amber alert, because nothing is flagged yet; the inspection card shows "—" for the next package; and a type with more received than declared has no bar (above).

## Push notifications

After sign-in the app asks for notification permission (Android 13 and later), gets the native FCM token, and registers it with the API for this person and device. The token is replaced when it changes and removed at sign-out, before the session is cleared. The notification channel is `floor-alerts` (high importance, vibration, and the device default sound: the channel names no sound, because a named one is looked up as a file the build does not ship). A tap opens the screen named in the message's `data.screen`; a screen the app does not have, or has not built yet, opens the home (`src/push/open-screen.ts`); `gate.arrivals` opens Receive, the delivery picker. A tap on a picker that is already open reads its list again. The install id is kept in `expo-secure-store` under `push.installId`. A refused permission is remembered under `push.permissionAsked`, so the prompt is not shown on every start.

Before go-live, add the Firebase file:

1. In the Firebase console, add an Android app with package `com.loomtiq.field` and download `google-services.json`.
2. Keep it outside the repository and set `EXPO_PUBLIC_GOOGLE_SERVICES_FILE` to its path when you build (`app.config.ts` reads it into `android.googleServicesFile`). Never commit it.
3. Build the development build again: the file is read at prebuild.

Without the file the app runs, but registers no token.

## Android SDK by hand

`run-android` asks `sdkmanager --licenses` when `cmdline-tools` is on `ANDROID_HOME`, and writes the standard Android SDK licence hash so Gradle may download Platform 37, Build-Tools 37.0.0 and NDK 27.1.12297006. If that download is blocked, install the same three in Android Studio's SDK Manager, then run:

```bash
"%ANDROID_HOME%\cmdline-tools\latest\bin\sdkmanager" --licenses
"%ANDROID_HOME%\cmdline-tools\latest\bin\sdkmanager" "platforms;android-37" "build-tools;37.0.0" "ndk;27.1.12297006"
```

Use JDK 17 for that window. JDK 21 is installed as the system `JAVA_HOME`; do not change it. If the Adoptium folder above is missing, `C:\Program Files\Java\jdk-17` is the other JDK 17 on this machine: point the `run-android` target at it.

`expo-build-properties` 58.0.12 sets compile SDK 37, target SDK 37 and build-tools 37.0.0. It has no NDK field (the schema rejects unknown keys). React Native 0.88.2 already pins NDK `27.1.12297006` in its Gradle version catalog, which is the NDK this app builds with.

## Build on this machine

These are the steps that installed the field app on the Pixel_6a emulator.

1. Install dependencies into this checkout, which has its own `node_modules` directory:

```bash
pnpm install --frozen-lockfile --offline
```

That install reused the local store and finished in 2 minutes 21 seconds. Platform 37, Build-Tools 37.0.0 and NDK 27.1.12297006 were already in the SDK, so Gradle did not download them.

2. Start the Pixel_6a emulator. Its system image is `android-36` / `google_apis_playstore` / `x86_64` (Android 16). A saved snapshot quit during boot, so start a cold boot and wait until `adb devices` lists `emulator-5554` and `adb shell getprop sys.boot_completed` prints `1`:

```bash
emulator -avd Pixel_6a -no-snapshot-load
```

3. Run `pnpm exec nx run mobile:run-android`. The target sets `JAVA_HOME` to JDK 17 for that process only. `app.config.ts` applies `plugins/with-short-cmake-path.ts`, an Expo config plugin that adds one block to the generated `android/build.gradle`. The block sets the `expo-modules-core` CMake `buildStagingDirectory` to `<home>/lq-cxx/expo-modules-core`. Running prebuild again does not add the block twice. The plugin never writes into `node_modules`: pnpm hard-links those files from its store, so a write there would change every install on the machine.

`emulator` is not on `PATH` here; start it as `"$ANDROID_HOME/emulator/emulator.exe" -avd Pixel_6a -no-snapshot-load`. `expo run:android` stays running as the Metro server after it installs the app; stop it with Ctrl+C when you are done.

Clearing `android/app/.cxx` and the `expo-modules-core` `.cxx` directory did not stop Ninja reporting `manifest 'build.ninja' still dirty after 100 tries`. Mapping the checkout to `L:` with `subst` did not either: CMake rewrote the build directory back to the long `D:` path. The short CMake directory is what let the build finish.

First build, with the Gradle cache partly warm: Gradle took 6 minutes 56 seconds (313 tasks: 127 ran, 154 came from the cache, 32 were up to date) and the whole command about 9 minutes. Gradle downloaded nothing it did not already have. A second build with no clean took 31 to 42 seconds (7 tasks ran, 306 were up to date) and reinstalled the app.

## Glossary

| Term                | Meaning                                                                                                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Field app           | This Expo development build, Android only.                                                                                                                                     |
| Redirect scheme     | `com.loomtiq.field`, the custom scheme the native sign-in redirect uses.                                                                                                       |
| Launcher            | The signed-out screen: header, language row, the typed sign-in button, and the badge card, tap row and recent people, each turned off with its reason where it cannot be used. |
| Device code         | The secret an administrator makes for one handheld. The app stores it at enrolment. The kit and the sign-in service call it the device credential.                             |
| Enrolled device     | A handheld that holds a device code the sign-in service accepts.                                                                                                               |
| Issued badge        | A badge the sign-in service made. Its QR code starts with `lq1.` and is a secret.                                                                                              |
| Employee-code badge | A badge whose QR code is just the employee code. A device takes it only where its policy allows employee codes.                                                                |
| Temporary PIN       | A PIN a supervisor hands out. It works once, and only to set one's own PIN.                                                                                                    |
| Slot                | A launcher prop drawn turned off with a reason until its feature fills it.                                                                                                     |
| Route               | One place the app can show (`AppRoute`).                                                                                                                                       |
| Route map           | `src/navigation/routes.ts`: the routes and the built screens.                                                                                                                  |
| Connection          | Online or Offline, shown in the status strip, from `/health` and API calls.                                                                                                    |
| Scan outcome        | What a scan asks the home to do: open one thing, say nothing matched, or list several to pick from.                                                                            |
| Turned-off slot     | A mockup element drawn muted and not pressable, with the reason it is off.                                                                                                     |
| Lookup card         | What a scanned unit, place, variant or lot shows: its code and item, then its stock or its actions and history.                                                                |
| Put-away step       | One of scan the unit, scan the bin, confirm, kept in `src/putaway/putaway-steps.ts`.                                                                                           |
| Delivery picker     | Receive's first screen: the deliveries being unloaded, one card each; a tap chooses the goods receipt to work on.                                                              |
| Pallet in hand      | The pallet a scanned package is recorded on: its code and type, kept by the screen until it is closed, put down or found closed by the server.                                 |
| Pick list           | The matches of a scan that found several things; the person taps one.                                                                                                          |

## Troubleshooting

| Symptom                                                     | Cause and fix                                                                                                                                                                                                                                            |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gradle fails with a licence error                           | `sdkmanager --licenses` did not run. Accept licences with the commands above, then run `run-android` again.                                                                                                                                              |
| `Unsupported class file major version`                      | The build used JDK 21. Run `nx run mobile:run-android` so the target sets JDK 17, or set `JAVA_HOME` to the JDK 17 folder in that terminal only.                                                                                                         |
| SDK Platform 37 does not download                           | The network or the SDK manager blocked it. Install Platform 37, Build-Tools 37.0.0 and NDK 27.1.12297006 from Android Studio, then run again.                                                                                                            |
| Ninja: manifest still dirty after 100 tries                 | The CMake build directory is inside the long pnpm path. Run `expo prebuild` again so `plugins/with-short-cmake-path.ts` puts a short `buildStagingDirectory` under the user home into `android/build.gradle`. Never edit `node_modules`.                 |
| The log says `Default FirebaseApp is not initialized`       | No `google-services.json` was set at build time. Follow Push notifications above, then build again.                                                                                                                                                      |
| The strip says Offline although the network works           | `/health` did not answer 200 within 5 seconds. Open `EXPO_PUBLIC_API_BASE_URL/health` from the device (the emulator reaches the host at `10.0.2.2`), and check the API is running.                                                                       |
| Putaway says "Your branch date is not set"                  | The working context has no `businessDate`: the person has no branch. Set the branch on the person in the web app; the device date is never used.                                                                                                         |
| Putaway says "Nothing matches F-B07-03" for a bin           | The bin label holds only the bin code. The server finds a place by its full path, so the label must hold it (`Fabric store/F-B07-03`). Reprint the label.                                                                                                |
| Putaway says "The result of the put-away is not known"      | The send got no usable answer (no network, a 500, or a reply that broke the contract). Confirm again: the same `commandId` is sent, so a put-away that did land is not done twice. The bin cannot change until it is answered.                           |
| Putaway says "The suggested bin could not be read"          | The suggestion read failed. Scan the bin you put it in: the server still checks the zone. Going offline and online again reads it again.                                                                                                                 |
| Putaway says "Your branch date could not be read"           | The working context did not answer. Check the connection, then press Try again.                                                                                                                                                                          |
| The app opens on "The setting ... is missing or invalid"    | The named setting is not set when Metro bundles the app. Set it in the environment, then restart Metro with `--clear`.                                                                                                                                   |
| "Nothing matches {code}" on a scanned unit                  | The unit read answered 404 for the id the scan found (the code shown is the unit's own), or the scan found nothing. Check the code exists in this branch.                                                                                                |
| The history is off or empty                                 | A 403 says "You may not see stock history". "History is shown for a unit that holds one kind of stock" means none or several stock keys. "History could not be loaded" means the read failed or its reply broke the contract.                            |
| A rack or a warehouse looks empty in the lookup             | The stock read covers stock directly in the scanned place, not in places inside it; it says "No stock directly in this place". Scan the bins inside to see their stock.                                                                                  |
| The stock list says "Showing the first {count} lines"       | The place or variant holds more than `pageSizeDefault` lines and the field app reads only the first page. The rest is not shown here yet.                                                                                                                |
| A scanned lot says "Stock by lot is not shown yet"          | The stock read has no lot filter (`stockQuerySchema`), so the list is turned off. Scan a bin or a variant to see stock.                                                                                                                                  |
| "Stock could not be loaded"                                 | The stock read answered with an error or a reply that broke the contract. A refusal of rights and a network failure have their own words.                                                                                                                |
| "You may not see deliveries" on Receive                     | The board read answered 403. The person's role lacks `purchasing.expected-receipt.view`; grant it in Access.                                                                                                                                             |
| "Deliveries could not be loaded" on Receive                 | The read failed with a server error, or its reply broke the `inboundBoardPageSchema` contract. Try again; if it repeats, compare the API and the contracts package versions.                                                                             |
| "The delivery shown may be old" on the unloading screen     | The receipt could not be read again after a pause or resume. If a notice says the action was saved, it was; press Try again to read the receipt. Pause and Resume stay off until it is read.                                                             |
| "The result is not known" after a scan on Receive           | The scan got no answer. Nothing else is recorded until it is judged: press "Send the scan again"; the same body and `commandId` go, so it is never recorded twice.                                                                                       |
| Recording is off on Receive, with a reason under the pallet | The reason names it: the pack's package types carry no `mayContain`, the receipt is not a draft, the branch date is not set, or the device is offline.                                                                                                   |
| The pause button reads "Send the pause again"               | The last send got no answer (no network, a 500). The screen keeps the command: pressing sends the same body with the same `commandId`, and the server applies it once.                                                                                   |
| The launcher says "This device is no longer enrolled"       | The service refused the stored device code: an administrator revoked it or made a new one. Make a new device code in the web app and enrol the device again.                                                                                             |
| "The device code could not be checked" at enrolment         | The service answered, but not with this device's settings: too many tries, a server fault, or an app and service of different versions. Nothing was stored. Wait a minute and enter the code again.                                                      |
| "This badge cannot be used on this device"                  | The badge holds only the employee code, and "Allow employee code and PIN" is off in the sign-in policy for the field app. Turn it on, or give the person an issued badge.                                                                                |
| "Sign-in was not accepted" with a PIN that should be right  | The service does not say why: a wrong PIN, a badge that was replaced, a temporary PIN that was used up or ran out, or a wait after too many wrong tries (it grows up to 15 minutes). Wait, then try again; if it still fails, issue a new temporary PIN. |
| "Too many sign-ins at once"                                 | The service limits sign-ins per network address, not per person, so many handhelds behind one address share the limit. The keys work again after the time the service names.                                                                             |
