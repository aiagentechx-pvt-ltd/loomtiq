import { sampleErrors, type InspectionUnitView } from '@loomtiq/contracts';

/** Why a unit in the sample must stay in it, in the server's words and order; null when it may be taken out. */
export function removalRefusal(
  unit: InspectionUnitView,
): (typeof sampleErrors)[keyof typeof sampleErrors] | null {
  if (unit.removal !== null) {
    return sampleErrors.unitRemovedFromSample;
  }
  if (unit.sampleOrigin === null) {
    return sampleErrors.unitNotInSample;
  }
  if (unit.sampleOrigin === 'flag' || unit.sampleOrigin === 'failed_unit') {
    return sampleErrors.unitJoinedByRule;
  }
  const hasLines = unit.measurements.length > 0 || unit.defects.length > 0;
  return hasLines || unit.state === 'finished' ? sampleErrors.unitHasResult : null;
}
