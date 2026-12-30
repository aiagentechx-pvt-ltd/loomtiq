import type { InspectionStandard, InspectionUnitView, Quantity } from '@loomtiq/contracts';
import { compareDecimal } from '@loomtiq/decimal';
import { convertQuantity, isKnownUnit, unitInfo } from '@loomtiq/quantity';
import {
  LengthStrip,
  quantityText,
  SectionCard,
  type LengthStripMark,
  type SwatchTone,
} from '@loomtiq/ui/form';
import { useMessages, type translate } from '@loomtiq/ui/shell';
import { labelOf } from './defects-table';
import type { DefectCatalogue } from './use-inspection-run';

type DefectLine = InspectionUnitView['defects'][number];

/** The characteristic that holds the measured length of a unit. */
const LENGTH_CHARACTERISTIC = 'actual_length';

/** The tones of the severity classes, from the lightest class on; any further class is as heavy as the last. */
const classTones: readonly SwatchTone[] = ['neutral', 'amber', 'rose'];
const HEAVIEST_TONE: SwatchTone = 'rose';
const ONE_POINT = '1';

/** The unit a position along the unit is given in: the standard's. */
export function lengthUnitOf(standard: InspectionStandard | null): string | null {
  return standard?.characteristics.find(({ code }) => code === LENGTH_CHARACTERISTIC)?.unit ?? null;
}

function isLength({ unit }: Quantity): boolean {
  return isKnownUnit(unit) && unitInfo(unit).dimension === 'length';
}

/** The length as measured; until then the unit's own quantity, when that is a length above zero. */
function lengthOf({ measurements, quantity }: InspectionUnitView): Quantity | null {
  const measured = measurements.find((line) => line.characteristicCode === LENGTH_CHARACTERISTIC);
  const length = measured?.value ?? quantity;
  if (length === null || !isLength(length)) return null;
  return compareDecimal(length.value, '0') > 0 ? length : null;
}

/** Where a defect lies, in the unit of the roll's length; null when it has no place there. */
function placeOn(length: Quantity, { along }: DefectLine): string | null {
  if (along === null || !isLength(along)) return null;
  const place = convertQuantity(along, length.unit, 'half-even').value;
  return compareDecimal(place, length.value) > 0 ? null : place;
}

function toneOf({ severityClass }: DefectLine, catalogue: DefectCatalogue): SwatchTone {
  const rank = catalogue.severityClasses.findIndex(({ code }) => code === severityClass);
  return classTones[rank] ?? HEAVIEST_TONE;
}

function pointsText(line: DefectLine, catalogue: DefectCatalogue, t: typeof translate): string {
  const points = labelOf(catalogue.severityClasses, line.severityClass);
  return points === ONE_POINT
    ? t('inspection.capture.along.onePoint')
    : t('inspection.capture.along.points', { points });
}

interface DefectsOfUnit {
  unit: InspectionUnitView;
  catalogue: DefectCatalogue;
}

/** The defects that the drawing cannot place: without a position, or past the length of the roll. */
function UnplacedDefects({
  lines,
  catalogue,
}: { lines: DefectLine[] } & Pick<DefectsOfUnit, 'catalogue'>) {
  const t = useMessages();
  return (
    <ul aria-label={t('inspection.capture.along.unplaced')}>
      {lines.map((line) => (
        <li key={line.lineId}>
          {t('inspection.capture.along.unplacedDefect', {
            defect: labelOf(catalogue.defects, line.defectCode),
            points: pointsText(line, catalogue, t),
            reason:
              line.along === null
                ? t('inspection.capture.along.noPlace')
                : t('inspection.capture.along.pastEnd', { along: quantityText(line.along) }),
          })}
        </li>
      ))}
    </ul>
  );
}

function PlacedDefects({ unit, catalogue, length }: DefectsOfUnit & { length: Quantity }) {
  const t = useMessages();
  const placed = unit.defects.map((line) => ({ line, place: placeOn(length, line) }));
  const marks = placed.flatMap(({ line, place }): LengthStripMark[] =>
    place === null
      ? []
      : [
          {
            place,
            tone: toneOf(line, catalogue),
            label: pointsText(line, catalogue, t),
            description: labelOf(catalogue.defects, line.defectCode),
          },
        ],
  );
  const unplaced = placed.filter(({ place }) => place === null).map(({ line }) => line);
  return (
    <>
      <LengthStrip label={t('inspection.capture.along.strip')} length={length} marks={marks} />
      {unplaced.length === 0 ? null : <UnplacedDefects lines={unplaced} catalogue={catalogue} />}
    </>
  );
}

/** Where along the unit its defects lie, each with its points. */
export function DefectsAlongRoll({
  unit,
  catalogue,
  unitLabel,
}: DefectsOfUnit & { unitLabel: string }) {
  const t = useMessages();
  const length = lengthOf(unit);
  const roll = unitLabel.toLowerCase();
  return (
    <SectionCard
      title={t('inspection.capture.along.title', { unitLabel: roll })}
      headerEnd={
        length === null ? undefined : (
          <span className="lq-field-hint">
            {t('inspection.capture.along.range', { length: quantityText(length) })}
          </span>
        )
      }
    >
      {length === null ? (
        <p role="status">{t('inspection.capture.along.noLength', { unitLabel: roll })}</p>
      ) : (
        <PlacedDefects unit={unit} catalogue={catalogue} length={length} />
      )}
    </SectionCard>
  );
}
