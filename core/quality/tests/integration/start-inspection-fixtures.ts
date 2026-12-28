import { z } from 'zod';
import type { InspectionStandard } from '@loomtiq/contracts';
import {
  createScoringRegistry,
  type QualityPorts,
  type ScoringMethod,
  type ScoringParameters,
} from '../../index';
import { GRANTED } from './request-fixtures';

export const REGISTERED_METHOD_KEY = 'method_a';
const UNREGISTERED_METHOD_KEY = 'method_missing';
export const METHOD_VERSION = 3;
export const STANDARD_PARAMETERS: ScoringParameters = {
  zeta: { limit: '1.5', bands: ['2.5', '4'] },
  alpha: '10',
};

export const STARTER_GRANTED: ReadonlySet<string> = new Set([
  ...GRANTED,
  'quality.inspection.save',
]);

function standardOf(code: string, scoringMethodKey: string): InspectionStandard {
  return {
    code,
    version: 2,
    packVersion: '2026.12',
    label: `Standard ${code}`,
    isDefault: code === 'standard_a',
    unitLabel: 'Unit',
    minimumUnits: 2,
    characteristics: [{ code: 'length', label: 'Length', unit: 'MTR', required: true }],
    measures: [{ code: 'score', label: 'Score', decimals: 1 }],
    scoringMethodKey,
    sampling: null,
    samplingTable: null,
  };
}

const method: ScoringMethod = {
  key: REGISTERED_METHOD_KEY,
  version: METHOD_VERSION,
  parametersSchema: z.custom<ScoringParameters>(),
  scoreUnit: () => ({ measures: [], grade: null, verdict: 'pass' }),
  scoreLot: () => ({ measures: [], grade: null, verdict: 'pass' }),
};

const scoringMethods = createScoringRegistry();
scoringMethods.register(method);

export const standardA = standardOf('standard_a', REGISTERED_METHOD_KEY);
export const standardWithoutMethod = standardOf('standard_b', UNREGISTERED_METHOD_KEY);

export const catalogue = {
  severityClasses: [{ code: 'minor', label: 'Minor', hint: null }],
  zones: [{ code: 'edge', label: 'Edge' }],
  defects: [{ code: 'defect_a', label: 'Defect A', severityClasses: ['minor'] }],
};

export const startPorts: Required<
  Pick<QualityPorts, 'standards' | 'defectCatalogue' | 'scoringMethods'>
> = {
  standards: () => [
    { standard: standardA, parameters: STANDARD_PARAMETERS },
    { standard: standardWithoutMethod, parameters: {} },
  ],
  defectCatalogue: () => catalogue,
  scoringMethods,
};
