# Field app

Expo development build for Android. It opens on a sign-in launcher laid out as `design/screens/AUTH-Floor.dc.html`: status strip, brand header, language row, then a bottom button that starts the password route (it opens IAM's page for employee code and password). The badge card, tap-card row and recent users are slots that draw nothing until their features exist. Once signed in, the home shows who is signed in and a Sign out button. A saved session survives an app restart; a refused refresh returns to the launcher. Badge, PIN and idle sign-out come later.

The language row switches between English, বাংলা, हिन्दी, தமிழ் and සිංහල. The choice is kept on the device in `expo-secure-store` (key `language.locale`) and read at start-up. Start-up loads Nunito and the four Noto Sans families with `expo-font` (`src/language/field-fonts.ts`) and draws nothing until they are loaded; a font that fails to load falls back to the system font. The four translations are machine-drafted and need native review (see `platform/i18n/README.md`).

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
| `EXPO_PUBLIC_IDLE_MINUTES`          | Environment. Whole minutes, above zero. Shown in the shared-device line; the idle sign-out itself is later. |

The home shows the employee code, read from the access token's `login_id` claim: the token carries no display name.

```bash
pnpm exec nx run mobile:lint
pnpm exec nx run mobile:typecheck
pnpm exec nx run mobile:test
pnpm exec nx run mobile:build
pnpm exec nx run mobile:run-android
```

`build` is `expo export --platform android`. It bundles for CI and does not run Gradle. `run-android` is for this machine: the target sets `JAVA_HOME` to `C:\Program Files\Eclipse Adoptium\jdk-17.0.17.10-hotspot` for its own process, writes the Android SDK licence, and runs `expo run:android`.

The redirect scheme is `com.loomtiq.field`, the same custom scheme as `com.loomtiq.field:/oauth/callback`.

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

| Term            | Meaning                                                                   |
| --------------- | ------------------------------------------------------------------------- |
| Field app       | This Expo development build, Android only.                                |
| Redirect scheme | `com.loomtiq.field`, the custom scheme the native sign-in redirect uses.  |
| Launcher        | The signed-out screen: header, language row and the typed sign-in button. |
| Slot            | A launcher prop that draws nothing until its feature gives it content.    |

## Troubleshooting

| Symptom                                                  | Cause and fix                                                                                                                                                                                                                            |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Gradle fails with a licence error                        | `sdkmanager --licenses` did not run. Accept licences with the commands above, then run `run-android` again.                                                                                                                              |
| `Unsupported class file major version`                   | The build used JDK 21. Run `nx run mobile:run-android` so the target sets JDK 17, or set `JAVA_HOME` to the JDK 17 folder in that terminal only.                                                                                         |
| SDK Platform 37 does not download                        | The network or the SDK manager blocked it. Install Platform 37, Build-Tools 37.0.0 and NDK 27.1.12297006 from Android Studio, then run again.                                                                                            |
| Ninja: manifest still dirty after 100 tries              | The CMake build directory is inside the long pnpm path. Run `expo prebuild` again so `plugins/with-short-cmake-path.ts` puts a short `buildStagingDirectory` under the user home into `android/build.gradle`. Never edit `node_modules`. |
| The app opens on "The setting ... is missing or invalid" | The named setting is not set when Metro bundles the app. Set it in the environment, then restart Metro with `--clear`.                                                                                                                   |
