# mobile

The field app. It is `tier:product` with `runtime:mobile`. Work only in this folder.

Import `runtime:universal` packages such as `@loomtiq/contracts` and `@loomtiq/i18n`. Do not import `@loomtiq/ui` or `@loomtiq/db`: those belong to other runtimes, and lint rejects them.

The office kit is not the field kit. Screens here are React Native.

`build` exports the Android JavaScript bundle and does not run Gradle. `run-android` is local only: its process sets `JAVA_HOME` to JDK 17 and accepts the Android SDK licences.
