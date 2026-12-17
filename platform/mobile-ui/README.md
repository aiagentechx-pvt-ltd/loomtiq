# platform/mobile-ui

Platform library `@loomtiq/mobile-ui` (`runtime:mobile`). The field app's screens are built from this kit only, as web screens are built from `@loomtiq/ui`.

`MobileUiProvider` builds the look from `@loomtiq/tokens` (the light scheme and `floorDensity`) and the words from `@loomtiq/i18n`. `FloorFrame` is the page: a 28px status strip, an app bar, scrolling content and a bottom bar of 56px buttons. `ScanDock` is the scan field. `MessageText` is a line of catalogue text (title, body or small support line). The signed-out launcher is `LauncherFrame` (status strip, header, content, footer) with `BrandHeader`, `LanguageRow`, `LauncherCard`, `OutlinedAction` and `NoticeLine`. The kit has no SVG library, so the logo, key and shield glyphs are drawn from views.

```bash
pnpm exec nx test platform-mobile-ui
```

## Glossary

| Term         | Meaning                                                                                                  |
| ------------ | -------------------------------------------------------------------------------------------------------- |
| Floor frame  | The page frame every field screen sits in. Title and status are catalogue keys, not text.                |
| Scan dock    | A text field that keeps focus. A handheld scanner types the code and Enter (DataWedge keystroke output). |
| Keyboard key | The button beside the scan dock that brings the soft keyboard up for typing a code by hand.              |

## Troubleshooting

| Symptom                                       | Cause and fix                                                                                            |
| --------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `useMobileUi was called outside ...`          | The screen is not under `MobileUiProvider`. The app root mounts it.                                      |
| A scan types into the field but sends nothing | The scanner profile does not send Enter after the code. Set the DataWedge keystroke output to add Enter. |
| The title draws under the status bar          | The frame adds `StatusBar.currentHeight` on Android. A new screen that skips `FloorFrame` does not.      |
