# Field app design

The mockups are `design/screens/MOB-*.dc.html`. The field app uses the floor density from `@loomtiq/tokens` (`floorDensity`: 48px controls, 56px buttons, 18px text).

## Frame

A 28px status strip, an app bar with the title, scrolling content, and a bottom bar of 56px buttons. Title, status and button labels are catalogue keys. On Android the frame adds the system status bar height at the top.

## Scanning

The handhelds (Zebra TC26 and TC21) and the DS2208 desk scanner run DataWedge in keystroke output: a scan arrives as typed text and then Enter. There is no native scanner module.

`ScanDock` is a text field that keeps focus. Enter gives the trimmed code once; the field then clears and keeps focus. A blank Enter does nothing. The soft keyboard stays down so it does not cover the screen; the keyboard button brings it up for typing a code by hand. The camera is a later fallback.
