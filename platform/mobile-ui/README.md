# platform/mobile-ui

Platform library `@loomtiq/mobile-ui` (`runtime:mobile`). The field app's screens are built from this kit only, as web screens are built from `@loomtiq/ui`.

`MobileUiProvider` builds the look from `@loomtiq/tokens` (the light scheme and `floorDensity`) and the words from `@loomtiq/i18n`. It holds the chosen language (`initialLocale`, English when none; `onLocaleChange` tells the app to keep a pick), `t()` reads in it, and `fontFamily(weight)` names the font face for it: Nunito for Latin text and Noto Sans Bengali, Devanagari, Tamil or Sinhala for bn, hi, ta and si, in the five weights 400, 600, 700, 800 and 900. `KitText` is the kit's `Text`: it turns a style's `fontWeight` into that face, because a custom font on Android ignores `fontWeight`. The app loads the faces with expo-font; the kit only names them. `FloorFrame` is the page: a 28px status strip (`placeText` and `connection`), a header (`leading` menu or back, `titleKey` and `subtitleKey` with values, `trailing` with a count or an `offReasonKey`), scrolling content and a `dock` slot; `actions` (a bottom bar of 56px buttons) stays for now. `ScanDock` is the scan field. `PinPad` is the PIN keypad: a dot per digit entered, ten digit keys and a delete key of 56px or more, `onComplete` with the PIN, and it clears itself when `errorKey` is set. `MessageText` is a line of catalogue text (title, body or small support line). The signed-out launcher is `LauncherFrame` (status strip, header, content, footer) with `BrandHeader`, `LanguageRow` (pressing a chip calls `onSelect` with its code), `LauncherCard`, `OutlinedAction` and `NoticeLine`. `ViewfinderCard` is the "Scan your ID badge" card: a 150px dark view with a cyan frame and a scan line over its `children` (the app passes the camera), and the line stays still when the system reduces motion. `Viewfinder` is that view on its own (a `height` and the camera as `children`). `scanAccepted()` and `scanRefused()` vibrate with two different patterns and make no sound. `FieldCard` is the mockups' card (`tone` plain, ok, warning, error or accent; optional `labelKey` heading), `LabelValueGrid` lays `{ labelKey, text }` pairs in `columns` equal columns (two by default, three on a tablet) and lets a long value wrap in its cell, `StatusTag` is a one-line pill whose `tone` is a `colours.tones` name or `neutral` (grey) and whose `labelKey` words are always shown, and `BigReadout` draws a code at 24 (`standard`) or 36 (`large`). `FieldButton` is the 56px button (`tone` plain or primary); with `offReasonKey`, or with no `onPress` (then "Not built yet"), it is drawn muted, does nothing when pressed, and shows the reason under it (hidden from screen readers) and as its hint. `ButtonRow` puts buttons side by side, each taking an equal share of the width. `ProgressBar` takes whole counts `done` and `total` and reads "74 of 120"; `done` above `total` counts as `total`, and started but unfinished work fills between 1% and 99%. `StepList` is the numbered checklist of `{ labelKey, labelValues?, state }` steps (done, current, waiting); each row is one element read as "Done, <label>", "Now, <label>" or "Waiting, <label>". The kit has no SVG library, so the logo, key and shield glyphs are drawn from views.

```bash
pnpm exec nx test platform-mobile-ui
```

## Glossary

| Term            | Meaning                                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Floor frame     | The page frame every field screen sits in. Title, subtitle and labels are catalogue keys; the place line arrives already written out. |
| Scan dock       | A text field that keeps focus. A handheld scanner types the code and Enter (DataWedge keystroke output).                              |
| Face            | One loaded font file, such as `NotoSansTamil_700Bold`: a family at one weight.                                                        |
| PIN pad         | Digit keys and a delete key for gloved hands; the screen shows one dot per digit, never the digits.                                   |
| Field card      | The white card of a field screen; its border and fill say ok, warning, error or accent, and a heading says what it holds.             |
| Turned-off slot | A control the mockup draws that is not built or not allowed yet: drawn muted, not pressable, with its reason shown.                   |
| Keyboard key    | The button beside the scan dock that brings the soft keyboard up for typing a code by hand.                                           |

## Troubleshooting

| Symptom                                        | Cause and fix                                                                                            |
| ---------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `useMobileUi was called outside ...`           | The screen is not under `MobileUiProvider`. The app root mounts it.                                      |
| A scan types into the field but sends nothing  | The scanner profile does not send Enter after the code. Set the DataWedge keystroke output to add Enter. |
| Text draws in the system font, or boxes appear | The app did not load that face, or a part uses `Text` from `react-native` instead of `KitText`.          |
| The title draws under the status bar           | The frame adds `StatusBar.currentHeight` on Android. A new screen that skips `FloorFrame` does not.      |
