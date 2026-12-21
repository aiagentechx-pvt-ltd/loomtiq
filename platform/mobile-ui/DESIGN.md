# Field app design

The mockups are `design/screens/MOB-*.dc.html`. The field app uses the floor density from `@loomtiq/tokens` (`floorDensity`: 48px controls, 56px buttons, 18px text).

## Frame

A 28px status strip (place on the left, connection on the right), a header (a 44px leading menu or back button, the title with an optional subtitle, an optional 44px trailing button with a count), scrolling content, and a dock below the content and outside the scroll area. The old bottom bar of 56px buttons (`actions`) stays until the Home screen moves to the dock. Titles, subtitles and button labels are catalogue keys, with values for the `{...}` places. A trailing button given `offReasonKey` is turned off and reads the reason as its hint. On Android the frame adds the system status bar height at the top.

## Scanning

The handhelds (Zebra TC26 and TC21) and the DS2208 desk scanner run DataWedge in keystroke output: a scan arrives as typed text and then Enter. There is no native scanner module.

`ScanDock` is a text field that keeps focus. Enter gives the trimmed code once; the field then clears and keeps focus. A blank Enter does nothing. The soft keyboard stays down so it does not cover the screen; the keyboard button brings it up for typing a code by hand. The camera is a later fallback.

`Viewfinder` is the camera view: a dark view of a given height with a cyan frame and a moving line, still when the system reduces motion or the part is turned off. A scan gives vibration only, no sound: `scanAccepted()` is one short pulse and `scanRefused()` is two longer pulses, so they can be told apart through a glove.
