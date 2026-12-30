# fabric-inspection

Product `loomtiq`. Postgres schema `fabric_inspection.*`. Nx tags: `product:loomtiq`, `module:fabric-inspection`, `type:domain`, `type:application`, `type:infra`, `type:api`, `runtime:server`. Screens for this module go in a `ui/` folder with its own `project.json` tagged `runtime:web`.

Other modules import only `index.ts` (`@loomtiq/fabric-inspection`).

Migrations live in `infra/migrations` and are applied by the platform migration runner. See `platform/db/README.md`.

## Glossary

- **Points:** the penalty a defect adds to a unit, by its severity class (`classPoints`).
- **Band:** a range of unit points that ends at `upTo` and carries a grade and a verdict. Bands ascend strictly.
- **Grade:** the code of the band a unit's figure falls in.
- **Points per area:** a unit's total points × `per` × f² ÷ (length × width in metres), where f is the exact metre factor of `areaBasis.lengthUnit` from the unit table. Computed with exact decimals and rounded once, half-up, to `resultDecimals`. The rounded figure is the one shown and compared: at or below a band's `upTo` falls in that band.
- **Limits a tenant may set** (`fourPointLimits`): `unit_pass` (the edge of the last passing band), `unit_tolerance` (the edge of the last band within tolerance) and `lot_average`. One left out keeps the pack's value, the bands must still rise, and the lot limit stays below the end of the last failing band. A unit's figure shows the edge above which the unit fails (`unit_tolerance`, or `unit_pass` when no band is within tolerance); the lot figure shows `lot_average`.
- **Lot figure:** the plain mean of the finished units' stored, rounded figures, rounded once. Above `lotAverageLimit` the lot fails; otherwise it is `within_tolerance` when any unit is not `pass`.

## The four_point method

`fourPointMethod` (key `four_point`, version 1) implements the `ScoringMethod` port of `@loomtiq/quality`. It is pure: no database, no clock, and the same figures whatever the order of the defects. Unit measures are `points_total` and `points_per_area`; the lot measure is `average_points_per_area`. Every value is a decimal string.

## Troubleshooting

| Refusal                                      | Cause                                                                     | Fix                                                                   |
| -------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `missing_characteristics`                    | The unit has no measurement for the length or width characteristic.       | Record the length and width before scoring.                           |
| `unit_size_refused`                          | A length or width is zero, negative, or not in a length unit such as MTR. | Correct the measurement with a positive value in a length unit.       |
| `unknown_severity_class`                     | A defect's severity class is not in `classPoints`.                        | Add the class to the standard's `classPoints` or fix the defect line. |
| `areaBasis.lengthUnit` refused at host start | The basis unit is not a length unit of the unit table.                    | Use an upper-case length code such as `YRD` or `MTR`.                 |

## Point limits screen

`PointLimitsScreen` shows the pack's value of each limit, which the screen calls the _standard value_, the one in use now and a planned change (`design/screens/INS-PointLimits.dc.html`). A person with the edit right saves limits from a chosen day, returns to the standard values, or cancels a planned change. While a change is planned no other can be entered. When the answer to a change never came, the form is locked and "Send again" sends the same command.

## Capture screen: which roll to inspect

The unit picker, on the desktop and in the tablet's dialog, is `SampleUnits` of `@loomtiq/quality/ui`. With a sampling plan it lists the sample first, each unit with its state and where it came from, and puts the other units behind "Show other units". A scan still picks any unit; one outside the sample joins it with its first reading or defect. "Take out" on the chosen unit asks for a reason of the pack and names the unit that takes its place. In a further round the units that an earlier round judged are named in one line and cannot be picked. "Finish and scan next" goes to the next open unit to inspect.

## Capture screen: defects along the roll

`DefectsAlongRoll` draws each defect at its place on the kit's `LengthStrip`, with the pack's word for its points. The length is the measured `actual_length`; until it is measured, the unit's own quantity when that is a length; without either the card says that the length is missing. A position in another length unit is converted for the drawing by the unit table's factor. A defect without a position, or past the end, is listed under the drawing. The tones follow the order of the pack's severity classes, from the lightest on.

## Capture screen: photos of a defect

The form and the tablet's pad take up to five photos of the defect (`DefectPhotos` of `@loomtiq/quality/ui`) and send their file ids with it. Saving the defect waits while a photo is on its way or failed, and says so. The defects table of the desktop links the photos of a recorded defect; the tablet's short list does not show them. Without `uploadPhoto` in the port the control is off and says why.

## Capture screen: finishing the lot

`FourPointCaptureScreen` has the `FinishLotButton` of `@loomtiq/quality/ui`. It opens a dialog, which shows how many units are finished and the minimum the standard needs, then sends `finishInspection` with the run's `requestVersion`. On success `onFinished` fires and the dialog closes. A refusal stays in the dialog. When the answer never came, the dialog says "Not saved" and the next press sends the same command again, so a lot the server did finish is not refused. The `touch` prop nests `UiKitProvider density="floor"` and switches to the tablet layout (`design/screens/TAB-FourPoint.dc.html`), whose form, result and buttons fit one 1194 by 834 screen without scrolling, with the photos and the defects along the roll below them: `TabletLayout` draws a dark header bar with the standard, the unit and chips (`UnitChips`) that open the unit picker and the readings editor in small dialogs; the left column has `TabletDefectPad` (`TapTiles` for the points with the position field, the defect with a More tile when the catalogue has more than eight, and the zone, then Undo last and Save defect); the right column has the live result with `DefectsSoFarCard` inside it, the lot and the finish buttons. It uses the same commands as the desktop form. The machine meter is not shown.

| Refusal                        | Cause                                                 | Fix                                |
| ------------------------------ | ----------------------------------------------------- | ---------------------------------- |
| `too_few_units_inspected`      | Fewer units are finished than the standard's minimum. | Finish more units, then try again. |
| `inspection_unit_not_finished` | A unit has readings or defects but is not finished.   | Finish that unit, then try again.  |
