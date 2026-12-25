import { parseDecimal, plainString } from '@loomtiq/decimal';

/** One text for one figure: the database gives `10` back as `10.000000`. */
export const plainFigure = (value: string | null) =>
  value === null ? null : plainString(parseDecimal(value));
