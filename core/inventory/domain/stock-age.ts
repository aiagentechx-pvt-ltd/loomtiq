import { daysBetween } from '@loomtiq/periods';

/** The rules of the pack topic `stock-health`, with the words of its bands already in English. */
export interface StockHealthRules {
  readonly ageBands: readonly StockAgeBand[];
  /** Null: the pack says of no age that it is old. */
  readonly oldAfterDays: number | null;
  readonly idleDayChoices: readonly number[];
}

interface StockAgeBand {
  readonly label: string;
  readonly firstDay: number;
  /** Null for the open band at the end. */
  readonly lastDay: number | null;
}

/** How many packages have the same age. */
export interface PackagesOfAge {
  readonly ageDays: number;
  readonly packages: number;
}

/** The packages in each band. The bands follow each other from day 0, so each age is in one. */
export function packagesByBand(
  bands: readonly StockAgeBand[],
  packagesOfAges: readonly PackagesOfAge[],
) {
  return bands.map((band) => ({
    ...band,
    packages: packagesOfAges
      .filter(
        ({ ageDays }) =>
          ageDays >= band.firstDay && (band.lastDay === null || ageDays <= band.lastDay),
      )
      .reduce((total, { packages }) => total + packages, 0),
  }));
}

/** The days from a posting to today. A posting may be dated after today: then it is 0 days old. */
export function daysSince(postedOn: string, today: string): number {
  return Math.max(0, daysBetween(postedOn, today));
}
