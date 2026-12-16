# Field app

Empty Expo development build for Android. The root screen shows the product name from the translation catalogue (`shell.header.brand` in `@loomtiq/i18n`).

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

## Glossary

| Term            | Meaning                                                                  |
| --------------- | ------------------------------------------------------------------------ |
| Field app       | This Expo development build, Android only.                               |
| Redirect scheme | `com.loomtiq.field`, the custom scheme the native sign-in redirect uses. |

## Troubleshooting

| Symptom                                | Cause and fix                                                                                                                                    |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Gradle fails with a licence error      | `sdkmanager --licenses` did not run. Accept licences with the commands above, then run `run-android` again.                                      |
| `Unsupported class file major version` | The build used JDK 21. Run `nx run mobile:run-android` so the target sets JDK 17, or set `JAVA_HOME` to the JDK 17 folder in that terminal only. |
| SDK Platform 37 does not download      | The network or the SDK manager blocked it. Install Platform 37, Build-Tools 37.0.0 and NDK 27.1.12297006 from Android Studio, then run again.    |
