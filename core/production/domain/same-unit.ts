/** Figures are combined by their values alone, so a caller that mixes units is stopped here. */
export function assertSameUnit(leftUnit: string, rightUnit: string): void {
  if (leftUnit !== rightUnit) {
    throw new RangeError(`A quantity in ${leftUnit} cannot be combined with one in ${rightUnit}.`);
  }
}
