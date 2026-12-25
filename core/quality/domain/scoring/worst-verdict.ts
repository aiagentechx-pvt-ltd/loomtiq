import type { InspectionVerdict } from './method';

export function worstOf(verdicts: readonly InspectionVerdict[]): InspectionVerdict {
  if (verdicts.includes('fail')) {
    return 'fail';
  }
  return verdicts.includes('within_tolerance') ? 'within_tolerance' : 'pass';
}
