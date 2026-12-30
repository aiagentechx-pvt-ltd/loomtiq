# platform/i18n

Platform library `@loomtiq/i18n` (`runtime:universal`). The shared English catalogue and `translate` / `formatMessage` live in `src/`. `availableLocales` lists the languages that have a catalogue, with their own names: English, বাংলা, हिन्दी, தமிழ் and සිංහල. `translate(key, values, localeCode)` reads a message in a language and falls back to English for a key that language lacks or a language with no catalogue. `@loomtiq/ui` and `@loomtiq/ui/shell` re-export them.

The web app is in English, so its alias of `@loomtiq/i18n` (`products/loomtiq/apps/web/alias.ts`) points to `src/english.ts`, which leaves the other languages out: the browser downloads the catalogue before it shows the sign-in page. The field app and the API load `src/index.ts`. What the web app needs from `@loomtiq/i18n` is exported from both files. If the web app gets languages, it loads each one on demand.

```bash
pnpm exec nx test platform-i18n
```

## Field-app languages: machine-drafted, needs native review

`bn.ts` (Bengali for Bangladesh), `hi.ts` (Hindi), `ta.ts` (Tamil) and `si.ts` (Sinhala) hold the words the field app uses today, typed `Catalogue` (a `Partial` of the English keys), so a key English does not have fails typecheck. A native reader signs each language off before go-live. Until then every key below, in each of the four languages, is machine-drafted and needs native review. `loomtiq` and `Loomtiq Floor` are the product name and stay in Latin letters.

| Needs native review (all four languages) | Keys                                                 |
| ---------------------------------------- | ---------------------------------------------------- |
| bn, hi, ta, si                           | `floor.brand`                                        |
| bn, hi, ta, si                           | `floor.batch.*`                                      |
| bn, hi, ta, si                           | `floor.receive.batch.*`                              |
| bn, hi, ta, si                           | `floor.gate.*`                                       |
| bn, hi, ta, si                           | `floor.home.scanPass.*`                              |
| bn, hi, ta, si                           | `floor.lookup.result.*`                              |
| bn, hi, ta, si                           | `floor.lookup.stockEmptyLot`                         |
| bn, hi, ta, si                           | `floor.lookup.stockTotal`                            |
| bn, hi, ta, si                           | `inspection.capture.verdict.*`                       |
| bn, hi, ta, si                           | `floor.enrol.title`                                  |
| bn, hi, ta, si                           | `floor.enrol.hint`                                   |
| bn, hi, ta, si                           | `floor.enrol.confirm`                                |
| bn, hi, ta, si                           | `floor.enrol.mismatch`                               |
| bn, hi, ta, si                           | `floor.nfc.title`                                    |
| bn, hi, ta, si                           | `floor.nfc.hint`                                     |
| bn, hi, ta, si                           | `floor.nfc.unavailable`                              |
| bn, hi, ta, si                           | `floor.pin.delete`                                   |
| bn, hi, ta, si                           | `floor.pin.title`                                    |
| bn, hi, ta, si                           | `floor.pin.wrong`                                    |
| bn, hi, ta, si                           | `floor.pin.tryLater`                                 |
| bn, hi, ta, si                           | `floor.pin.notActive`                                |
| bn, hi, ta, si                           | `floor.recent.title`                                 |
| bn, hi, ta, si                           | `floor.signIn.pinAction`                             |
| bn, hi, ta, si                           | `floor.signIn.scanHint`                              |
| bn, hi, ta, si                           | `floor.signIn.scanTitle`                             |
| bn, hi, ta, si                           | `floor.header.subtitle`                              |
| bn, hi, ta, si                           | `floor.language.label`                               |
| bn, hi, ta, si                           | `floor.signIn.eyebrow`                               |
| bn, hi, ta, si                           | `floor.signIn.idleNotice`                            |
| bn, hi, ta, si                           | `floor.signIn.passwordAction`                        |
| bn, hi, ta, si                           | `floor.startup.device`                               |
| bn, hi, ta, si                           | `floor.startup.setting`                              |
| bn, hi, ta, si                           | `floor.startup.title`                                |
| bn, hi, ta, si                           | `floor.status.unit`                                  |
| bn, hi, ta, si                           | `scan.hint`                                          |
| bn, hi, ta, si                           | `scan.label`                                         |
| bn, hi, ta, si                           | `scanResult.lastScans`                               |
| bn, hi, ta, si                           | `shell.connection.offline`                           |
| bn, hi, ta, si                           | `shell.connection.offlineBanner.body`                |
| bn, hi, ta, si                           | `shell.connection.offlineBanner.title`               |
| bn, hi, ta, si                           | `shell.connection.offlineBanner.waiting`             |
| bn, hi, ta, si                           | `shell.connection.offlineChip`                       |
| bn, hi, ta, si                           | `shell.connection.online`                            |
| bn, hi, ta, si                           | `shell.connection.sending`                           |
| bn, hi, ta, si                           | `shell.header.brand`                                 |
| bn, hi, ta, si                           | `shell.signIn.employeeCode`                          |
| bn, hi, ta, si                           | `shell.signIn.failed`                                |
| bn, hi, ta, si                           | `shell.signIn.signingIn`                             |
| bn, hi, ta, si                           | `shell.user.menu`                                    |
| bn, hi, ta, si                           | `shell.user.signOut`                                 |
| bn, hi, ta, si                           | `shell.home.greeting.morning`                        |
| bn, hi, ta, si                           | `shell.home.greeting.afternoon`                      |
| bn, hi, ta, si                           | `shell.home.greeting.evening`                        |
| bn, hi, ta, si                           | `floor.frame.status`                                 |
| bn, hi, ta, si                           | `floor.frame.back`                                   |
| bn, hi, ta, si                           | `floor.frame.openMenu`                               |
| bn, hi, ta, si                           | `floor.frame.notifications`                          |
| bn, hi, ta, si                           | `floor.dock.mode.camera`                             |
| bn, hi, ta, si                           | `floor.dock.mode.scanner`                            |
| bn, hi, ta, si                           | `floor.dock.mode.type`                               |
| bn, hi, ta, si                           | `floor.dock.mode.rfid`                               |
| bn, hi, ta, si                           | `floor.dock.label`                                   |
| bn, hi, ta, si                           | `floor.dock.submit`                                  |
| bn, hi, ta, si                           | `floor.dock.device.scannerReady`                     |
| bn, hi, ta, si                           | `floor.dock.device.tapField`                         |
| bn, hi, ta, si                           | `floor.dock.device.cameraOn`                         |
| bn, hi, ta, si                           | `floor.dock.device.cameraRefused`                    |
| bn, hi, ta, si                           | `floor.dock.device.typeCode`                         |
| bn, hi, ta, si                           | `floor.dock.off.rfid`                                |
| bn, hi, ta, si                           | `floor.dock.off.offlineQueue`                        |
| bn, hi, ta, si                           | `floor.dock.offlineQueue`                            |
| bn, hi, ta, si                           | `floor.off.notBuilt`                                 |
| bn, hi, ta, si                           | `floor.off.needsNetwork`                             |
| bn, hi, ta, si                           | `floor.off.withApprovals`                            |
| bn, hi, ta, si                           | `floor.off.noHardware`                               |
| bn, hi, ta, si                           | `floor.idle.signedOut`                               |
| bn, hi, ta, si                           | `floor.home.queue.title`                             |
| bn, hi, ta, si                           | `floor.home.queue.gatePasses`                        |
| bn, hi, ta, si                           | `floor.home.queue.vehicles`                          |
| bn, hi, ta, si                           | `floor.home.queue.expectedToday`                     |
| bn, hi, ta, si                           | `floor.home.queue.putAway`                           |
| bn, hi, ta, si                           | `floor.home.openInbox`                               |
| bn, hi, ta, si                           | `floor.home.receive`                                 |
| bn, hi, ta, si                           | `floor.home.putaway`                                 |
| bn, hi, ta, si                           | `floor.home.stockLookup`                             |
| bn, hi, ta, si                           | `floor.home.rfidSweep`                               |
| bn, hi, ta, si                           | `floor.home.scan.title`                              |
| bn, hi, ta, si                           | `floor.home.scan.body`                               |
| bn, hi, ta, si                           | `floor.home.scan.hint`                               |
| bn, hi, ta, si                           | `floor.home.noMatch`                                 |
| bn, hi, ta, si                           | `floor.home.severalMatches`                          |
| bn, hi, ta, si                           | `floor.home.subtitle`                                |
| bn, hi, ta, si                           | `floor.home.scanForbidden`                           |
| bn, hi, ta, si                           | `floor.home.scanFailed`                              |
| bn, hi, ta, si                           | `floor.home.queueWaiting`                            |
| bn, hi, ta, si                           | `floor.home.scanAnything.off`                        |
| bn, hi, ta, si                           | `floor.signIn.off.badgeCard`                         |
| bn, hi, ta, si                           | `floor.signIn.off.tapRow`                            |
| bn, hi, ta, si                           | `floor.signIn.off.recent`                            |
| bn, hi, ta, si                           | `floor.lookup.title`                                 |
| bn, hi, ta, si                           | `floor.lookup.hint`                                  |
| bn, hi, ta, si                           | `floor.lookup.status.available`                      |
| bn, hi, ta, si                           | `floor.lookup.status.quality_hold`                   |
| bn, hi, ta, si                           | `floor.lookup.status.on_hold`                        |
| bn, hi, ta, si                           | `floor.lookup.status.blocked`                        |
| bn, hi, ta, si                           | `floor.lookup.status.damaged`                        |
| bn, hi, ta, si                           | `floor.lookup.lot`                                   |
| bn, hi, ta, si                           | `floor.lookup.place`                                 |
| bn, hi, ta, si                           | `floor.lookup.moveToBin`                             |
| bn, hi, ta, si                           | `floor.lookup.putOnHold`                             |
| bn, hi, ta, si                           | `floor.lookup.printLabel`                            |
| bn, hi, ta, si                           | `floor.lookup.reportIssue`                           |
| bn, hi, ta, si                           | `floor.lookup.history`                               |
| bn, hi, ta, si                           | `floor.lookup.move.from`                             |
| bn, hi, ta, si                           | `floor.lookup.move.to`                               |
| bn, hi, ta, si                           | `floor.lookup.move.scanBin`                          |
| bn, hi, ta, si                           | `floor.lookup.move.confirm`                          |
| bn, hi, ta, si                           | `floor.lookup.move.done`                             |
| bn, hi, ta, si                           | `floor.lookup.move.samePlace`                        |
| bn, hi, ta, si                           | `floor.lookup.move.zoneRefused`                      |
| bn, hi, ta, si                           | `floor.lookup.move.routeRefused`                     |
| bn, hi, ta, si                           | `floor.lookup.move.unknown`                          |
| bn, hi, ta, si                           | `floor.lookup.move.forbidden`                        |
| bn, hi, ta, si                           | `floor.lookup.move.leavesParent`                     |
| bn, hi, ta, si                           | `floor.lookup.move.off.sending`                      |
| bn, hi, ta, si                           | `floor.lookup.move.off.noPlace`                      |
| bn, hi, ta, si                           | `floor.lookup.move.off.quality`                      |
| bn, hi, ta, si                           | `floor.lookup.move.off.noBranchDate`                 |
| bn, hi, ta, si                           | `floor.lookup.hold.reason`                           |
| bn, hi, ta, si                           | `floor.lookup.hold.chooseReason`                     |
| bn, hi, ta, si                           | `floor.lookup.hold.confirm`                          |
| bn, hi, ta, si                           | `floor.lookup.hold.done`                             |
| bn, hi, ta, si                           | `floor.lookup.hold.heldFor`                          |
| bn, hi, ta, si                           | `floor.lookup.hold.unknown`                          |
| bn, hi, ta, si                           | `floor.lookup.hold.forbidden`                        |
| bn, hi, ta, si                           | `floor.lookup.hold.off.sending`                      |
| bn, hi, ta, si                           | `floor.lookup.hold.off.noBranchDate`                 |
| bn, hi, ta, si                           | `floor.lookup.hold.off.empty`                        |
| bn, hi, ta, si                           | `floor.lookup.hold.off.quality`                      |
| bn, hi, ta, si                           | `floor.lookup.hold.off.held`                         |
| bn, hi, ta, si                           | `floor.lookup.hold.off.notAvailable`                 |
| bn, hi, ta, si                           | `floor.lookup.hold.off.reasonsLoading`               |
| bn, hi, ta, si                           | `floor.lookup.hold.off.reasonsFailed`                |
| bn, hi, ta, si                           | `floor.lookup.hold.off.noReasons`                    |
| bn, hi, ta, si                           | `floor.lookup.off.printLabel`                        |
| bn, hi, ta, si                           | `floor.lookup.off.reportIssue`                       |
| bn, hi, ta, si                           | `floor.lookup.off.history`                           |
| bn, hi, ta, si                           | `floor.putaway.title`                                |
| bn, hi, ta, si                           | `floor.putaway.take`                                 |
| bn, hi, ta, si                           | `floor.putaway.putIn`                                |
| bn, hi, ta, si                           | `floor.putaway.aisleRack`                            |
| bn, hi, ta, si                           | `floor.putaway.levelSlot`                            |
| bn, hi, ta, si                           | `floor.putaway.scanned`                              |
| bn, hi, ta, si                           | `floor.putaway.scanBin`                              |
| bn, hi, ta, si                           | `floor.putaway.scanBinHint`                          |
| bn, hi, ta, si                           | `floor.putaway.confirmDrop`                          |
| bn, hi, ta, si                           | `floor.putaway.binFull`                              |
| bn, hi, ta, si                           | `floor.putaway.suggest.reading`                      |
| bn, hi, ta, si                           | `floor.putaway.suggest.offline`                      |
| bn, hi, ta, si                           | `floor.putaway.suggest.failed`                       |
| bn, hi, ta, si                           | `floor.putaway.suggest.different`                    |
| bn, hi, ta, si                           | `floor.putaway.suggest.zone`                         |
| bn, hi, ta, si                           | `floor.putaway.suggest.reason.zone_matches_status`   |
| bn, hi, ta, si                           | `floor.putaway.suggest.reason.has_room`              |
| bn, hi, ta, si                           | `floor.putaway.suggest.reason.no_limit`              |
| bn, hi, ta, si                           | `floor.putaway.suggest.noPlace.no_zone_takes_status` |
| bn, hi, ta, si                           | `floor.putaway.suggest.noPlace.every_place_full`     |
| bn, hi, ta, si                           | `floor.putaway.suggest.noPlace.nothing_free`         |
| bn, hi, ta, si                           | `floor.putaway.done`                                 |
| bn, hi, ta, si                           | `floor.putaway.empty`                                |
| bn, hi, ta, si                           | `floor.receive.title`                                |
| bn, hi, ta, si                           | `floor.receive.pause`                                |
| bn, hi, ta, si                           | `floor.receive.resume`                               |
| bn, hi, ta, si                           | `floor.receive.scanned`                              |
| bn, hi, ta, si                           | `floor.receive.currentPallet`                        |
| bn, hi, ta, si                           | `floor.receive.flagged`                              |
| bn, hi, ta, si                           | `floor.receive.inspectionPick`                       |
| bn, hi, ta, si                           | `floor.receive.flagIssue`                            |
| bn, hi, ta, si                           | `floor.receive.closePallet`                          |
| bn, hi, ta, si                           | `floor.receive.hint`                                 |
| bn, hi, ta, si                           | `floor.receive.chooseDelivery`                       |
| bn, hi, ta, si                           | `floor.receive.empty`                                |
| bn, hi, ta, si                           | `floor.receive.off.varianceRule`                     |
| bn, hi, ta, si                           | `floor.receive.off.sampling`                         |
| bn, hi, ta, si                           | `floor.receive.pauseReason.typed`                    |
| bn, hi, ta, si                           | `floor.receive.pauseReason.send`                     |
| bn, hi, ta, si                           | `floor.receive.pauseReason.empty`                    |
| bn, hi, ta, si                           | `floor.receive.flag.about`                           |
| bn, hi, ta, si                           | `floor.receive.flag.why`                             |
| bn, hi, ta, si                           | `floor.receive.flag.keep`                            |
| bn, hi, ta, si                           | `floor.receive.flag.sendAgain`                       |
| bn, hi, ta, si                           | `floor.receive.flag.forbidden`                       |
| bn, hi, ta, si                           | `floor.receive.flag.off.noReasons`                   |
| bn, hi, ta, si                           | `floor.receive.flag.off.noPackage`                   |
| bn, hi, ta, si                           | `floor.receive.flag.off.reasonsLoading`              |
| bn, hi, ta, si                           | `floor.receive.flag.off.reasonsFailed`               |
| bn, hi, ta, si                           | `floor.receive.flag.off.unanswered`                  |
| bn, hi, ta, si                           | `floor.receive.flag.send`                            |
| bn, hi, ta, si                           | `floor.receive.flag.sending`                         |
| bn, hi, ta, si                           | `floor.receive.flag.photo`                           |
| bn, hi, ta, si                           | `floor.receive.flag.photoCount`                      |
| bn, hi, ta, si                           | `floor.receive.flag.photoAdd`                        |
| bn, hi, ta, si                           | `floor.receive.flag.photoTake`                       |
| bn, hi, ta, si                           | `floor.receive.flag.photoClose`                      |
| bn, hi, ta, si                           | `floor.receive.flag.photoRemove`                     |
| bn, hi, ta, si                           | `floor.receive.flag.photoRefused`                    |
| bn, hi, ta, si                           | `floor.receive.flag.photoNotTaken`                   |
| bn, hi, ta, si                           | `floor.receive.flag.photoFailed`                     |
| bn, hi, ta, si                           | `floor.receive.flag.photoTooLarge`                   |
| bn, hi, ta, si                           | `floor.receive.flag.off.started`                     |
| bn, hi, ta, si                           | `floor.receive.flag.off.photosFull`                  |
| bn, hi, ta, si                           | `floor.receive.flag.off.cameraStarting`              |
| bn, hi, ta, si                           | `floor.receive.flag.off.taking`                      |
| bn, hi, ta, si                           | `floor.textField.count`                              |
| bn, hi, ta, si                           | `floor.device.enrol`                                 |
| bn, hi, ta, si                           | `floor.device.enrolHint`                             |
| bn, hi, ta, si                           | `floor.device.codeHint`                              |
| bn, hi, ta, si                           | `floor.device.checking`                              |
| bn, hi, ta, si                           | `floor.device.codeRefused`                           |
| bn, hi, ta, si                           | `floor.device.codeNotChecked`                        |
| bn, hi, ta, si                           | `floor.device.codeNeedsNetwork`                      |
| bn, hi, ta, si                           | `floor.device.codeNotSaved`                          |
| bn, hi, ta, si                           | `floor.device.enrolled`                              |
| bn, hi, ta, si                           | `floor.device.place`                                 |
| bn, hi, ta, si                           | `floor.device.done`                                  |
| bn, hi, ta, si                           | `floor.device.noLongerEnrolled`                      |
| bn, hi, ta, si                           | `floor.device.storeFailed`                           |
| bn, hi, ta, si                           | `floor.device.notRead`                               |
| bn, hi, ta, si                           | `floor.device.tryAgain`                              |
| bn, hi, ta, si                           | `floor.badge.notAllowed`                             |
| bn, hi, ta, si                           | `floor.badge.cameraRefused`                          |
| bn, hi, ta, si                           | `floor.pin.notFinished`                              |
| bn, hi, ta, si                           | `floor.enrol.wrongLength`                            |
| bn, hi, ta, si                           | `floor.enrol.tooSimple`                              |
| bn, hi, ta, si                           | `floor.enrol.sameAsTemporary`                        |
| bn, hi, ta, si                           | `floor.enrol.refused`                                |
| bn, hi, ta, si                           | `floor.enrol.notSaved`                               |
| bn, hi, ta, si                           | `floor.enrol.maybeSet`                               |
| bn, hi, ta, si                           | `floor.enrol.leaveTitle`                             |
| bn, hi, ta, si                           | `floor.enrol.leaveHint`                              |
| bn, hi, ta, si                           | `floor.enrol.leave`                                  |
| bn, hi, ta, si                           | `floor.enrol.stay`                                   |
| bn, hi, ta, si                           | `floor.pin.signingInAs`                              |
| bn, hi, ta, si                           | `floor.codePin.label`                                |
| bn, hi, ta, si                           | `floor.codePin.continue`                             |
| bn, hi, ta, si                           | `floor.codePin.invalid`                              |
| bn, hi, ta, si                           | `floor.idle.warning`                                 |
| bn, hi, ta, si                           | `floor.idle.warningAbsolute`                         |
| bn, hi, ta, si                           | `floor.idle.stay`                                    |
| bn, hi, ta, si                           | `floor.idle.signedOutAbsolute`                       |
| bn, hi, ta, si                           | `floor.idle.signedOutRefused`                        |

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
