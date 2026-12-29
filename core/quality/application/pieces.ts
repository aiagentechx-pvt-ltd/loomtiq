import { sampleErrors } from '@loomtiq/contracts';
import { parseDecimal, plainString } from '@loomtiq/decimal';
import { isKnownUnit, unitInfo } from '@loomtiq/quantity';
import { readSamplingSnapshot } from '../domain/sampling';
import { CaptureRefusal, type OpenUnit } from './capture-support';

/** What a unit holds: a decimal text and the code of its unit of measure. */
export interface HeldQuantity {
  readonly quantityValue: string;
  readonly quantityUnit: string;
}

/** Whether the unit table counts this unit in wholes, as it does pieces and pairs but not dozens. */
function countsWholes(unitCode: string): boolean {
  if (!isKnownUnit(unitCode)) {
    return false;
  }
  const { dimension, decimals } = unitInfo(unitCode);
  return dimension === 'count' && decimals === 0;
}

/** The pieces a unit holds. Refused when it is not counted in whole pieces, naming its quantity. */
export function piecesIn({ quantityValue, quantityUnit }: HeldQuantity): number {
  const quantity = parseDecimal(quantityValue);
  if (!countsWholes(quantityUnit) || !quantity.isInteger()) {
    throw new CaptureRefusal(sampleErrors.piecesBasisNeedsCountUnit, 'requestId', [
      `${plainString(quantity)} ${quantityUnit}`,
    ]);
  }
  return quantity.toNumber();
}

/**
 * The pieces checked to store with a finished unit. A plan on pieces needs them, at most as many as
 * the unit holds; any other inspection refuses them and stores null.
 */
export function piecesToStore(
  { samplingSnapshot, ...unit }: OpenUnit,
  piecesChecked: number | undefined,
): number | null {
  const plan = samplingSnapshot === null ? null : readSamplingSnapshot(samplingSnapshot).plan;
  if (plan?.basis !== 'pieces') {
    if (piecesChecked !== undefined) {
      throw new CaptureRefusal(sampleErrors.piecesCheckedNotAllowed, 'piecesChecked');
    }
    return null;
  }
  if (piecesChecked === undefined) {
    throw new CaptureRefusal(sampleErrors.piecesCheckedRequired, 'piecesChecked');
  }
  if (piecesChecked > piecesIn(unit)) {
    throw new CaptureRefusal(sampleErrors.piecesCheckedTooMany, 'piecesChecked');
  }
  return piecesChecked;
}
