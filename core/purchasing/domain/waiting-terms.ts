import { type Money, money } from '@loomtiq/money';

/** The rate as its currency stores it. A refusal names the currency and the value. */
export function checkedWaitingRate(rate: Money): Money {
  try {
    return money(rate.amount, rate.currency);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new RangeError(
      `The rate "${rate.amount}" in "${rate.currency}" is not allowed. ${reason}`,
    );
  }
}
