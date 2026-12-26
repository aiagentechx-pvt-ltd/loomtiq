import { parseDecimal, plainString } from '@loomtiq/decimal';

/** One text for one figure: the database gives `10` back as `10.000000`. */
export function plainFigure(value: string): string;
export function plainFigure(value: string | null): string | null;
export function plainFigure(value: string | null): string | null {
  return value === null ? null : plainString(parseDecimal(value));
}
