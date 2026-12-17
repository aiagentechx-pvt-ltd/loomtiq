# platform/i18n

Platform library `@loomtiq/i18n` (`runtime:universal`). The shared English catalogue and `translate` / `formatMessage` live in `src/`. `availableLocales` lists the languages that have a catalogue, with their own names: English, বাংলা, हिन्दी, தமிழ் and සිංහල. `translate(key, values, localeCode)` reads a message in a language and falls back to English for a key that language lacks or a language with no catalogue. `@loomtiq/ui` and `@loomtiq/ui/shell` re-export them.

```bash
pnpm exec nx test platform-i18n
```

## Field-app languages: machine-drafted, needs native review

`bn.ts` (Bengali for Bangladesh), `hi.ts` (Hindi), `ta.ts` (Tamil) and `si.ts` (Sinhala) hold the words the field app uses today, typed `Catalogue` (a `Partial` of the English keys), so a key English does not have fails typecheck. A native reader signs each language off before go-live. Until then every key below, in each of the four languages, is machine-drafted and needs native review. `loomtiq` and `Loomtiq Floor` are the product name and stay in Latin letters.

| Needs native review (all four languages) | Keys                                     |
| ---------------------------------------- | ---------------------------------------- |
| bn, hi, ta, si                           | `floor.brand`                            |
| bn, hi, ta, si                           | `floor.enrol.title`                      |
| bn, hi, ta, si                           | `floor.enrol.hint`                       |
| bn, hi, ta, si                           | `floor.enrol.confirm`                    |
| bn, hi, ta, si                           | `floor.enrol.mismatch`                   |
| bn, hi, ta, si                           | `floor.enrol.done`                       |
| bn, hi, ta, si                           | `floor.nfc.title`                        |
| bn, hi, ta, si                           | `floor.nfc.hint`                         |
| bn, hi, ta, si                           | `floor.nfc.unavailable`                  |
| bn, hi, ta, si                           | `floor.pin.delete`                       |
| bn, hi, ta, si                           | `floor.pin.title`                        |
| bn, hi, ta, si                           | `floor.pin.wrong`                        |
| bn, hi, ta, si                           | `floor.pin.tryLater`                     |
| bn, hi, ta, si                           | `floor.pin.notActive`                    |
| bn, hi, ta, si                           | `floor.recent.title`                     |
| bn, hi, ta, si                           | `floor.signIn.pinAction`                 |
| bn, hi, ta, si                           | `floor.signIn.scanHint`                  |
| bn, hi, ta, si                           | `floor.signIn.scanTitle`                 |
| bn, hi, ta, si                           | `floor.header.subtitle`                  |
| bn, hi, ta, si                           | `floor.home.signedIn`                    |
| bn, hi, ta, si                           | `floor.language.label`                   |
| bn, hi, ta, si                           | `floor.signIn.eyebrow`                   |
| bn, hi, ta, si                           | `floor.signIn.idleNotice`                |
| bn, hi, ta, si                           | `floor.signIn.passwordAction`            |
| bn, hi, ta, si                           | `floor.startup.device`                   |
| bn, hi, ta, si                           | `floor.startup.setting`                  |
| bn, hi, ta, si                           | `floor.startup.title`                    |
| bn, hi, ta, si                           | `floor.status.unit`                      |
| bn, hi, ta, si                           | `scan.hint`                              |
| bn, hi, ta, si                           | `scan.keyboard`                          |
| bn, hi, ta, si                           | `scan.label`                             |
| bn, hi, ta, si                           | `scanResult.lastScans`                   |
| bn, hi, ta, si                           | `shell.connection.offline`               |
| bn, hi, ta, si                           | `shell.connection.offlineBanner.body`    |
| bn, hi, ta, si                           | `shell.connection.offlineBanner.title`   |
| bn, hi, ta, si                           | `shell.connection.offlineBanner.waiting` |
| bn, hi, ta, si                           | `shell.connection.offlineChip`           |
| bn, hi, ta, si                           | `shell.connection.online`                |
| bn, hi, ta, si                           | `shell.connection.sending`               |
| bn, hi, ta, si                           | `shell.header.brand`                     |
| bn, hi, ta, si                           | `shell.signIn.employeeCode`              |
| bn, hi, ta, si                           | `shell.signIn.failed`                    |
| bn, hi, ta, si                           | `shell.signIn.signingIn`                 |
| bn, hi, ta, si                           | `shell.user.signOut`                     |

A new key the field app starts to use is added to all four files; the field-app language spec fails until it is.

## Glossary

| Term      | Meaning                                                              |
| --------- | -------------------------------------------------------------------- |
| Catalogue | The messages of one language, keyed by the English catalogue's keys. |
| Fallback  | A key a language lacks reads in English.                             |

## Troubleshooting

| Symptom                                            | Cause and fix                                                                               |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| A screen shows English words in a language         | The key is missing from that language's file. Add it; the field-app language spec names it. |
| Typecheck says a key does not exist in `Catalogue` | The key is not in `en.ts`. Add the English message first.                                   |
