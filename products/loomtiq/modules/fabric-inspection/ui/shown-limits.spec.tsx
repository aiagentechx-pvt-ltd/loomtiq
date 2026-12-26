import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { InspectionUnitView, Score } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { SampleCaptureApi, sampleSetup } from './capture.sample';
import { LotSoFarCard } from './lot-so-far-card';
import { UnitResultCard } from './unit-result-card';

afterEach(cleanup);

/** A result as it is read back once stored: every figure and limit with six decimals. */
function storedScore(code: string, limit: string): Score {
  return {
    verdict: 'pass',
    grade: null,
    measures: [
      { code: 'points_total', value: '14.000000', unit: null, decimals: 0, limit: null },
      { code, value: '8.900000', unit: null, decimals: 1, limit },
    ],
  };
}

describe('the limit of a stored result', () => {
  it("#1222 TC17 shows a unit's limit without the zeros the store adds", async () => {
    const [first] = (await new SampleCaptureApi().run()).units;
    if (!first) {
      throw new Error('the sample run has no unit');
    }
    const unit: InspectionUnitView = {
      ...first,
      state: 'finished',
      missingCharacteristics: [],
      score: storedScore('points_per_area', '28.500000'),
    };
    render(
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <UnitResultCard unit={unit} unitLabel="Roll" standard={sampleSetup.standards[0] ?? null} />
      </UiKitProvider>,
    );
    expect(screen.getByText('Limit 28.5')).toBeInTheDocument();
  });

  it("#1222 TC17 shows the lot's limit beside its average", async () => {
    const run = await new SampleCaptureApi().run();
    const lotResult = {
      ...storedScore('average_points_per_area', '20.000000'),
      unitsInspected: 1,
      rounds: 1,
    };
    render(
      <UiKitProvider timeZone="UTC" colorScheme="light">
        <LotSoFarCard run={{ ...run, lotResult }} />
      </UiKitProvider>,
    );
    expect(screen.getByText('Lot average 8.9 · limit 20')).toBeInTheDocument();
  });
});
