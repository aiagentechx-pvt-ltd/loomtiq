import { isKnownUnit, unitInfo, UNITS } from '@loomtiq/quantity';
import { unitSymbol } from '@loomtiq/ui/form';
import { translate } from '@loomtiq/ui/shell';

/** The unit codes a reading may be typed in: the characteristic's own first, then those that convert to it. */
function acceptedUnitCodes(characteristicUnit: string): string[] {
  if (!isKnownUnit(characteristicUnit)) {
    return [characteristicUnit];
  }
  const { dimension, factor } = unitInfo(characteristicUnit);
  if (factor === null) {
    return [characteristicUnit];
  }
  const convertible = Object.values(UNITS).filter(
    (unit) =>
      unit.code !== characteristicUnit && unit.dimension === dimension && unit.factor !== null,
  );
  return [characteristicUnit, ...convertible.map((unit) => unit.code)];
}

export function unitOptions(characteristicUnit: string): { value: string; label: string }[] {
  return acceptedUnitCodes(characteristicUnit).map((code) => ({
    value: code,
    // C62 has an empty symbol, and an option needs words to be picked by.
    label: unitSymbol(code) || translate('form.quantity.noUnit'),
  }));
}
