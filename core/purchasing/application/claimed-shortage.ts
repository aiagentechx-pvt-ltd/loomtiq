import { compareDecimal, parseDecimal, plainString } from '@loomtiq/decimal';

/** What is still open of the earlier claims of an order line, by order line. */
export type OpenClaims = ReadonlyMap<string, string>;

/** Why goods cannot be claimed as short, as the confirm and the closing of a rest say it. */
export function claimsTooMuch(short: {
  claimed: string;
  claimable: string;
  openClaimed: string;
  unit: string;
  /** What the person can do instead of claiming all of it. */
  advice: string;
}): string {
  const { claimed, claimable, openClaimed, unit, advice } = short;
  const inEarlierClaims =
    compareDecimal(openClaimed, '0') > 0
      ? ` Earlier claims for this order line are still open for ${plainString(parseDecimal(openClaimed))} ${unit}. If those goods came or will not come, settle or withdraw the claims first.`
      : '';
  return `More is claimed as short than is missing now: ${claimed} ${unit} claimed, at most ${claimable} ${unit} possible. ${advice}${inEarlierClaims}`;
}
