import type { CSSProperties } from 'react';
import { compareDecimal, parseDecimal } from '@loomtiq/decimal';
import { quantityText } from '../form/quantity-text';
import { useMessages } from '../provider/use-ui';
import type { SwatchTone } from './chart-legend';
import { toneFill } from './tone-fill';

export interface LengthStripMark {
  /** Where it stands along the length: a decimal string, in the strip's unit. */
  place: string;
  tone: SwatchTone;
  /** The short word drawn on the mark, already translated. */
  label: string;
  /** What the word leaves out, for a screen reader, already translated. */
  description?: string;
}

interface PlacedMark {
  mark: LengthStripMark;
  /** From the start of the strip, 0 to 100. */
  percent: number;
  row: number;
}

const FULL_PERCENT = 100;
/**
 * Marks closer than this are stacked. It leaves room for a word of about 60 px, such as "4 points",
 * on a strip of 380 px or more; raise it for longer words.
 */
const MARK_WIDTH_PERCENT = 20;
const ROW_HEIGHT = 26;
const PADDING = 8;

function percentOf(place: string, length: string): number {
  const percent = parseDecimal(place).dividedBy(parseDecimal(length)).times(FULL_PERCENT);
  if (percent.isNegative() || percent.greaterThan(FULL_PERCENT)) {
    throw new Error(`LengthStrip mark at ${place} is outside the length ${length}`);
  }
  return percent.toNumber();
}

/** The marks from the start of the strip to its end, each in the first row where it hides no other. */
function placedMarks(marks: readonly LengthStripMark[], length: string): PlacedMark[] {
  const lastPercentOfRow: number[] = [];
  return [...marks]
    .sort((one, other) => compareDecimal(one.place, other.place))
    .map((mark) => {
      const percent = percentOf(mark.place, length);
      const freeRow = lastPercentOfRow.findIndex((last) => percent - last >= MARK_WIDTH_PERCENT);
      const row = freeRow === -1 ? lastPercentOfRow.length : freeRow;
      lastPercentOfRow[row] = percent;
      return { mark, percent, row };
    });
}

/** The mark moves back by its own share, so that one at the end does not stand past the strip. */
function markStyle({ mark, percent, row }: PlacedMark): CSSProperties {
  return {
    ...toneFill(mark.tone, 'soft'),
    top: PADDING + row * ROW_HEIGHT,
    left: `${percent}%`,
    transform: `translateX(-${percent}%)`,
  };
}

/**
 * Marks at their places along a measured length. Each is an item of a list that reads its place and
 * its word, so colour is never the only sign. Marks that would hide each other are stacked. The
 * strip converts nothing: every place is in the unit of the length. A length that is not above zero
 * and a mark outside the length are refused.
 */
export function LengthStrip({
  label,
  length,
  marks,
}: {
  /** What the strip shows, already translated. */
  label: string;
  length: { value: string; unit: string };
  marks: readonly LengthStripMark[];
}) {
  const t = useMessages();
  if (compareDecimal(length.value, '0') <= 0) {
    throw new Error(`LengthStrip length is ${length.value}, which is not above 0`);
  }
  const placed = placedMarks(marks, length.value);
  const rowCount = Math.max(1, ...placed.map(({ row }) => row + 1));
  return (
    <ul
      className="lq-length-strip"
      role="list"
      aria-label={label}
      style={{ height: PADDING * 2 + rowCount * ROW_HEIGHT }}
    >
      {placed.map((placedMark, index) => {
        const { place, label: word, description } = placedMark.mark;
        return (
          <li key={`${place}-${index}`} style={markStyle(placedMark)}>
            <span className="lq-sr-only">
              {t('form.lengthStrip.place', {
                place: quantityText({ value: place, unit: length.unit }),
              })}{' '}
            </span>
            {word}
            {description ? <span className="lq-sr-only"> {description}</span> : null}
          </li>
        );
      })}
    </ul>
  );
}
