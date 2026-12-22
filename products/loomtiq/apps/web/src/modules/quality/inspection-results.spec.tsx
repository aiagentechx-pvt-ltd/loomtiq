import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  qualityDecisionErrors,
  type InspectionRun,
  type InspectionUnitView,
  type Score,
} from '@loomtiq/contracts';
import {
  DispositionScreen,
  inspectionSetupSample,
  MemoryQualityApi,
  readyRequestSample,
  type InspectionReads,
} from '@loomtiq/quality/ui';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';

afterEach(cleanup);

const passScore: Score = {
  verdict: 'pass',
  grade: null,
  measures: [{ code: 'defect_count', value: '0', unit: null, decimals: 1, limit: '3' }],
};
const failScore: Score = {
  verdict: 'fail',
  grade: null,
  measures: [{ code: 'defect_count', value: '4', unit: null, decimals: 1, limit: '3' }],
};

function unitView(
  number: string,
  score: Score | null,
  state: InspectionUnitView['state'] = 'finished',
): InspectionUnitView {
  return {
    inspectionUnitId: `0199b2a0-7c31-7abc-8def-0a000000000${number}`,
    stockKeyId: `0199b2a0-7c31-7abc-8def-0c000000000${number}`,
    label: `UNIT-${number}`,
    quantity: { value: '10', unit: 'KG' },
    state,
    measurements: [],
    defects: [],
    score,
    scoreIsLive: false,
    missingCharacteristics: [],
  };
}

function runWith(
  units: InspectionUnitView[],
  lotResult: InspectionRun['lotResult'],
): InspectionRun {
  return {
    inspectionId: '0199b2a0-7c31-7abc-8def-0b0000000001',
    requestId: readyRequestSample.requestId,
    requestVersion: readyRequestSample.version,
    requestState: 'awaiting_decision',
    state: 'finished',
    standard: {
      code: 'standard_a',
      version: 1,
      label: 'Standard A',
      unitLabel: 'Unit',
      minimumUnits: 2,
    },
    units,
    lotResult,
  };
}

const passingRun = runWith([unitView('1', passScore), unitView('2', passScore)], {
  ...passScore,
  unitsInspected: 2,
});
const failedUnitRun = runWith([unitView('1', passScore), unitView('2', failScore)], {
  ...passScore,
  unitsInspected: 2,
});
const failedLotRun = runWith([unitView('1', passScore), unitView('2', passScore)], {
  ...failScore,
  unitsInspected: 2,
});

function inspectionReads(run: InspectionRun | null): InspectionReads {
  return {
    run: () => Promise.resolve(run),
    setup: () => Promise.resolve(inspectionSetupSample),
  };
}

function renderScreen(options: {
  api?: MemoryQualityApi;
  inspectionApi?: InspectionReads;
  colorScheme?: UiKitProviderProps['colorScheme'];
}) {
  const units = { ...readyRequestSample, unitCount: 3 };
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={options.colorScheme ?? 'light'}>
      <DispositionScreen
        api={options.api ?? new MemoryQualityApi([units])}
        requestId={readyRequestSample.requestId}
        canDecide
        onDecided={vi.fn()}
        {...(options.inspectionApi === undefined ? {} : { inspectionApi: options.inspectionApi })}
      />
    </UiKitProvider>,
  );
}

function tileOf(label: string): HTMLElement {
  const tile = screen.getByText(label).parentElement;
  if (tile === null) {
    throw new Error(`The tile "${label}" was not found`);
  }
  return tile;
}

describe('decision screen with an inspection', () => {
  it('#957 TC1 shows units inspected, the lot figure with its label and decimals, and failed units', async () => {
    renderScreen({ inspectionApi: inspectionReads(failedUnitRun) });
    await screen.findByText('Units inspected');
    expect(within(tileOf('Units inspected')).getByText('2 of 3')).toBeInTheDocument();
    const lot = tileOf('Defects');
    expect(within(lot).getByText('0.0')).toBeInTheDocument();
    expect(within(lot).getByText('Limit 3')).toBeInTheDocument();
    const failed = tileOf('Failed units');
    expect(within(failed).getByText('1')).toBeInTheDocument();
    expect(within(failed).getByText('UNIT-2')).toBeInTheDocument();
    const groups = tileOf('Groups');
    expect(within(groups).getByText('—')).toBeInTheDocument();
    expect(within(groups).getByText('Grouping by result is not set up yet')).toBeInTheDocument();
  });

  it('#957 TC2 shows each unit with its quantity, measures and a verdict word with a shape', async () => {
    renderScreen({ inspectionApi: inspectionReads(failedUnitRun) });
    const table = await screen.findByRole('table', { name: 'Test results by sample unit' });
    const passed = within(table).getByRole('row', { name: /UNIT-1/ });
    expect(within(passed).getByText('10 KG')).toBeInTheDocument();
    expect(within(passed).getByText('Defects 0.0')).toBeInTheDocument();
    expect(within(passed).getByText('Pass').querySelector('[data-status-shape]')).toHaveAttribute(
      'data-status-shape',
      'circle',
    );
    const failed = within(table).getByRole('row', { name: /UNIT-2/ });
    expect(within(failed).getByText('Fail').querySelector('[data-status-shape]')).toHaveAttribute(
      'data-status-shape',
      'octagon',
    );
  });

  it.each([
    [
      'a failed lot result',
      failedLotRun,
      'The lot failed its inspection, so it cannot be released.',
    ],
    ['a failed unit', failedUnitRun, 'A unit that failed its inspection cannot be released.'],
  ])('#957 TC3 turns Release off with its reason for %s', async (_name, run, reason) => {
    renderScreen({ inspectionApi: inspectionReads(run) });
    await screen.findByText('Units inspected');
    const release = screen.getByRole('button', { name: 'Release' });
    expect(release).toBeDisabled();
    expect(release).toHaveAccessibleDescription(reason);
  });

  it('#957 TC3 keeps Release on for a passing run and shows the server message when it refuses', async () => {
    const api = new MemoryQualityApi([{ ...readyRequestSample, unitCount: 3 }]);
    vi.spyOn(api, 'decide').mockResolvedValue({
      ok: false,
      failure: qualityDecisionErrors.lotResultFailed,
    });
    renderScreen({ api, inspectionApi: inspectionReads(passingRun) });
    await screen.findByText('Units inspected');
    const release = screen.getByRole('button', { name: 'Release' });
    expect(release).toBeEnabled();
    await userEvent.setup().click(release);
    expect(
      await screen.findByText('The lot failed its inspection, so it cannot be released.'),
    ).toBeInTheDocument();
  });

  it('#957 TC4 leaves the screen as it was when the request has no inspection', async () => {
    renderScreen({ inspectionApi: inspectionReads(null) });
    await screen.findByRole('heading', { level: 1 });
    expect(within(tileOf('Failed units')).getByText('—')).toBeInTheDocument();
    expect(screen.getByText('No results are recorded for this lot yet.')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Release' })).toBeEnabled();
  });

  it.each(['light', 'dark'] as const)(
    '#957 TC5 has no axe violations in %s',
    async (colorScheme) => {
      const { container } = renderScreen({
        inspectionApi: inspectionReads(failedUnitRun),
        colorScheme,
      });
      await screen.findByRole('table', { name: 'Test results by sample unit' });
      const results = await axe.run(container, { resultTypes: ['violations'] });
      expect(results.violations).toEqual([]);
    },
  );
});
