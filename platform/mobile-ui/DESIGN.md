# Field app design

The mockups are `design/screens/MOB-*.dc.html`. The field app uses the floor density from `@loomtiq/tokens` (`floorDensity`: 48px controls, 56px buttons, 18px text).

## Frame

A 28px status strip (place on the left, connection on the right), a header (a 44px leading menu or back button, the title with an optional subtitle, an optional 44px trailing button with a count or a `glyph`: `pause` draws the mockups' "II" at 18px and `resume` a play triangle, named by the button's `labelKey`), scrolling content, and a dock below the content and outside the scroll area. The old bottom bar of 56px buttons (`actions`) stays until the Home screen moves to the dock. Titles, subtitles and button labels are catalogue keys, with values for the `{...}` places. A trailing button given `offReasonKey` is turned off and reads the reason as its hint. On Android the frame adds the system status bar height at the top.

## Scanning

The handhelds (Zebra TC26 and TC21) and the DS2208 desk scanner run DataWedge in keystroke output: a scan arrives as typed text and then Enter. There is no native scanner module.

`ScanDock` is a text field that keeps focus. Enter gives the trimmed code once; the field then clears and keeps focus. A blank Enter does nothing. Above the field are four capture mode buttons from `MOB-Home`: Camera, Scanner, Type and RFID. In Scanner mode (the default) the soft keyboard stays down so it does not cover the screen; Type brings it up for typing a code by hand. Camera draws a `Viewfinder` with the app's camera above the field and goes back to Scanner after one read. A mode with no source is drawn muted, is not pressable and reads its reason: Camera when the app gives no `camera`, and RFID always. The submit button next to the field sends the code like Enter. Under the field a device line says only what the app can know (tap the field, camera on, type a code), never the trigger or a ring scanner, and the offline queue count shows as turned off until `offlineCount` is given.

`Viewfinder` is the camera view: a dark view of a given height with a cyan frame and a moving line, still when the system reduces motion or the part is turned off. A scan gives vibration only, no sound: `scanAccepted()` is one short pulse and `scanRefused()` is two longer pulses, so they can be told apart through a glove.

`BatchScanner` is `MOB-Camera`: the app's camera in a `Viewfinder`, the newest reads over it, the counts of the batch and "Done · review {count}". The screen keeps the batch with `useBatchScan(judge)`, where `judge` says whether a code is taken, and under which name, or why not. Each read is said in words as well as colour and is a live region, and a thing counts once however often it is read. The kit gives no vibration for a read: `batch.read` returns what it came to, and the screen calls `scanAccepted()` or `scanRefused()`. The torch and the zoom of the mockup are not drawn.

## Text

`TextField` is the one-line field for words a person types, such as a pause reason: at least 48px high, with the scan dock field's radius and border. The border is the control border, and the negative colour while there is an error. Enter does not submit it: a scanner pulled while the field has the focus types its code and Enter there, so sending always takes a button press. A screen that shows one next to a `ScanDock` sets the dock's `focusLent` while the field is open, so the scan field takes the focus back when it closes; without it the next scan has no field to go to.

## Tabs and checks

`TabRow` is the mockups' `.modes` row over a list (`MOB-GatePassList`): equal-width 48px tabs, 13px at weight 900, the chosen one filled with the primary colour. `CheckRow` is the mockups' `.chk` row (`MOB-GatePass`) for a check a person ticks: a 28px mark, a green tick when ticked and a grey dot when not, and the whole 48px row takes the press. `StepList` stays for steps that the app ticks by itself.
