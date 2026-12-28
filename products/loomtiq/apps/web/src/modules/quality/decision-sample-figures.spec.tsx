import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InspectionRun, InspectionUnitView, Score } from '@loomtiq/contracts';
import {
  DispositionScreen,
  MemoryQualityApi,
  readyRequestSample,
  sampledRunSample,
  samplingSample,
  type InspectionReads,
} from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const row = { ...readyRequestSample, unitCount: 40 };
const failed: Score = { verdict: 'fail', grade: null, measures: [] };

async function showDecision(run: InspectionRun | null) {
  const inspectionApi: InspectionReads = {
    run: () => Promise.resolve(run),
    setup: () => Promise.resolve(samplingSample.setup),
  };
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <DispositionScreen
        api={new MemoryQualityApi([row])}
        inspectionApi={inspectionApi}
        requestId={row.requestId}
        canDecide
        onDecided={vi.fn()}
      />
    </UiKitProvider>,
  );
  await screen.findByText(run === null ? 'Sample units inspected' : 'Units inspected');
}

const resultRows = () =>
  within(screen.getByRole('table', { name: /results/i }))
    .getAllByRole('row')
    .slice(1);

const changeUnits = (run: InspectionRun, change: (index: number) => Partial<InspectionUnitView>) =>
  run.units.map((unit, index) => ({ ...unit, ...change(index) }));

describe('the sample on the decision page', () => {
  it('#2074 TC1 names the units inspected, the plan and the raise', async () => {
    await showDecision(sampledRunSample);
    expect(screen.getByText('12 of 40')).toBeVisible();
    expect(
      screen.getByText('plan: 10 percent, minimum 4 · raised to 30 percent after a failed unit'),
    ).toBeVisible();
  });

  it('#2074 TC2 shows an inspection without a plan as before', async () => {
    await showDecision({ ...sampledRunSample, sample: null });
    expect(screen.getByText('12 of 40')).toBeVisible();
    expect(screen.getByText('The standard asks for at least 1')).toBeVisible();
    expect(resultRows()).toHaveLength(40);
  });

  it('#2074 TC3 a further round says what was asked for, and counts and lists every round', async () => {
    const { lotResult } = sampledRunSample;
    await showDecision({
      ...sampledRunSample,
      round: 2,
      furtherUnits: 4,
      lotResult: lotResult && { ...lotResult, unitsInspected: 16, rounds: 2 },
      units: changeUnits(sampledRunSample, (index) => {
        if (index >= 16) return {};
        return index < 12
          ? { score: null, earlierResult: { round: 1, verdict: index === 0 ? 'fail' : 'pass' } }
          : { score: { ...failed, verdict: 'pass' } };
      }),
    });
    expect(screen.getByText('16 of 40')).toBeVisible();
    expect(screen.getByText(/ · Round 2: 4 further units asked for$/)).toBeVisible();
    expect(resultRows()).toHaveLength(16);
    expect(screen.getByText('24 units not inspected')).toBeVisible();
    expect(within(resultRows()[0] ?? document.body).getByText('Fail')).toBeVisible();
  });

  it('#2074 TC3 counts the units of the earlier round while the further one is still open', async () => {
    await showDecision({
      ...sampledRunSample,
      state: 'open',
      round: 2,
      furtherUnits: 4,
      lotResult: null,
      units: changeUnits(sampledRunSample, (index) =>
        index < 12
          ? { score: null, earlierResult: { round: 1, verdict: 'pass' } }
          : { state: index < 14 ? 'finished' : 'open' },
      ),
    });
    expect(screen.getByText('14 of 40')).toBeVisible();
  });

  it('#2074 an open unit whose readings would fail has no result yet', async () => {
    await showDecision({
      ...sampledRunSample,
      state: 'open',
      lotResult: null,
      units: changeUnits(sampledRunSample, () => ({
        state: 'open',
        score: failed,
        scoreIsLive: true,
      })),
    });
    expect(screen.getByText('0 of 40')).toBeVisible();
    expect(screen.queryByText('Fail', { selector: 'td *' })).toBeNull();
  });

  it('#2074 TC4 lists the units with a result, and counts the others', async () => {
    await showDecision(sampledRunSample);
    expect(resultRows()).toHaveLength(12);
    expect(screen.getByText('28 units not inspected')).toBeVisible();
  });

  it('#2074 TC5 says that a skipped plan had no sample', async () => {
    const { sample } = sampledRunSample;
    await showDecision({
      ...sampledRunSample,
      sample: sample && { ...sample, skipped: true, targetSize: 0, lots: [] },
    });
    expect(screen.getByText('No sample: this request has no handling units')).toBeVisible();
  });

  it('#2074 TC6 says nothing about a sample without an inspection', async () => {
    await showDecision(null);
    expect(screen.queryByText(/plan:|Round|not inspected/)).toBeNull();
  });

  it('#2074 TC7 the first round of a lot that was inspected further reads as before', async () => {
    await showDecision({ ...sampledRunSample, requestState: 'decided' });
    expect(screen.queryByText(/Round/)).toBeNull();
    expect(screen.getByText('12 of 40')).toBeVisible();
  });
});
