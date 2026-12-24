import { describe, expect, it } from 'vitest';
import { integrationLimits } from '@loomtiq/contracts';
import { unitMappingsSample } from './integration-sample';
import { saveMappingsCommandOf } from './mapping-draft';

describe('unit mapping draft', () => {
  it('#504 TC4 a set over the limit is not sent, and the problem names the whole list', () => {
    const rows = Array.from({ length: integrationLimits.unitMappingsMax + 1 }, (_, index) => ({
      key: `row-${index}`,
      unit: `U${index}`,
      externalUnitCode: 'X',
      decimals: '0',
    }));

    expect(saveMappingsCommandOf(rows, unitMappingsSample)).toEqual({
      problems: { rows: 'integration.mapping.problem.tooMany' },
    });
  });
});
