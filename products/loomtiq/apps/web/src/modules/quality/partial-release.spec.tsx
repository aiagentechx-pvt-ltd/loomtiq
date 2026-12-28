import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InspectionRun, InspectionUnitView, Score } from '@loomtiq/contracts';
import {
  DispositionScreen,
  inspectionSetupSample,
  MemoryQualityApi,
  readyRequestSample,
  type InspectionReads,
} from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const passScore: Score = { verdict: 'pass', grade: null, measures: [] };
const failScore: Score = { verdict: 'fail', grade: null, measures: [] };

function unitView(number: number, score: Score): InspectionUnitView {
  return {
    inspectionUnitId: `0199b2a0-7c31-7abc-8def-0a000000000${String(number)}`,
    stockKeyId: `0199b2a0-7c31-7abc-8def-0c000000000${String(number)}`,
    label: `UNIT-${String(number)}`,
    quantity: { value: '10', unit: 'KG' },
    state: 'finished',
    measurements: [],
    defects: [],
    score,
    scoreIsLive: false,
    missingCharacteristics: [],
    earlierResult: null,
    lotCode: null,
    sampleOrigin: null,
    removal: null,
    piecesChecked: null,
  };
}

function runOf(units: InspectionUnitView[]): InspectionRun {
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
    lotResult: { ...passScore, unitsInspected: units.length, rounds: 1 },
    round: 1,
    furtherUnits: null,
    sample: null,
  };
}

/** Two failed units and three that passed, in a lot of forty. */
const twoFailedRun = runOf([
  unitView(1, passScore),
  unitView(2, failScore),
  unitView(3, failScore),
  unitView(4, passScore),
  unitView(5, passScore),
]);

function inspectionReads(run: InspectionRun | null): InspectionReads {
  return { run: () => Promise.resolve(run), setup: () => Promise.resolve(inspectionSetupSample) };
}

function renderScreen(api: MemoryQualityApi, run: InspectionRun | null = twoFailedRun) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <DispositionScreen
        api={api}
        requestId={readyRequestSample.requestId}
        canDecide
        onDecided={vi.fn()}
        inspectionApi={inspectionReads(run)}
      />
    </UiKitProvider>,
  );
}

function newApi() {
  return new MemoryQualityApi([{ ...readyRequestSample, unitCount: 40 }]);
}

async function choosePartial(user: ReturnType<typeof userEvent.setup>) {
  const partial = await screen.findByRole('radio', { name: 'Partial release' });
  await waitFor(() => {
    expect(partial).toBeEnabled();
  });
  await user.click(partial);
  return screen.findByRole('table', { name: 'Units to reject' });
}

describe('partial release on the decision screen', () => {
  it('#958 TC1 offers Partial release, with the failed units ticked and locked and Release off', async () => {
    const user = userEvent.setup();
    renderScreen(newApi());
    const table = await choosePartial(user);
    for (const label of ['UNIT-2', 'UNIT-3']) {
      const box = within(table).getByRole('checkbox', { name: `Reject ${label}` });
      expect(box).toBeChecked();
      expect(box).toBeDisabled();
    }
    const passed = within(table).getByRole('checkbox', { name: 'Reject UNIT-1' });
    expect(passed).not.toBeChecked();
    expect(passed).toBeEnabled();
    expect(screen.getByRole('radio', { name: 'Release the lot' })).toHaveAccessibleDescription(
      /cannot be released/,
    );
  });

  it('#1130 TC1 lines up the quantity heading with its numbers', async () => {
    renderScreen(newApi());
    const table = await choosePartial(userEvent.setup());
    const row = within(table).getByRole('row', { name: /UNIT-1/ });
    expect(within(table).getByRole('columnheader', { name: 'Quantity' })).toHaveClass('lq-qty');
    expect(within(row).getByRole('cell', { name: '10 KG' })).toHaveClass('lq-qty');
  });

  it('#957 TC1 words Partial release with the units released and the units rejected, and follows a tick', async () => {
    const user = userEvent.setup();
    renderScreen(newApi());
    const table = await choosePartial(user);
    const partial = screen.getByRole('radio', { name: 'Partial release' });
    expect(partial).toHaveAccessibleDescription(
      'Release 38 units to Available; block 2 as rejected.',
    );
    await user.click(within(table).getByRole('checkbox', { name: 'Reject UNIT-1' }));
    expect(partial).toHaveAccessibleDescription(
      'Release 37 units to Available; block 3 as rejected.',
    );
  });

  it('#958 TC1 keeps Partial release off with its reason when a failed unit has no stock key', async () => {
    const withoutKey = runOf([
      unitView(1, passScore),
      { ...unitView(2, failScore), stockKeyId: null },
    ]);
    renderScreen(newApi(), withoutKey);
    const partial = await screen.findByRole('radio', { name: 'Partial release' });
    await waitFor(() => {
      expect(partial).toBeDisabled();
    });
    expect(partial).toHaveTextContent('has no stock record of its own');
  });

  it('#958 TC2 sends a release with a reject for each unit rejected, the ticked third included', async () => {
    const user = userEvent.setup();
    const api = newApi();
    const decide = vi.spyOn(api, 'decide');
    renderScreen(api);
    const table = await choosePartial(user);
    await user.click(within(table).getByRole('checkbox', { name: 'Reject UNIT-4' }));
    await user.type(screen.getByRole('textbox', { name: /Remarks/ }), 'Holes in three units');
    await user.click(screen.getByRole('button', { name: 'Confirm partial release' }));
    expect(await screen.findByText('Partly released')).toBeInTheDocument();
    const [sent] = decide.mock.calls[0] ?? [];
    expect(sent).toMatchObject({
      action: 'release',
      unitActions: [
        { stockKeyId: '0199b2a0-7c31-7abc-8def-0c0000000002', action: 'reject' },
        { stockKeyId: '0199b2a0-7c31-7abc-8def-0c0000000003', action: 'reject' },
        { stockKeyId: '0199b2a0-7c31-7abc-8def-0c0000000004', action: 'reject' },
      ],
    });
  });

  it('#958 TC3 requires Remarks once a unit is rejected and names the field', async () => {
    const user = userEvent.setup();
    const api = newApi();
    const decide = vi.spyOn(api, 'decide');
    renderScreen(api);
    await choosePartial(user);
    await user.click(screen.getByRole('button', { name: 'Confirm partial release' }));
    expect(await screen.findByText('Say why the lot is rejected.')).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: /Remarks/ })).toBeInvalid();
    expect(decide).not.toHaveBeenCalled();
  });

  it('#958 TC4 reads the released and the rejected counts in words, not colour alone', async () => {
    const user = userEvent.setup();
    renderScreen(newApi());
    const table = await choosePartial(user);
    await user.click(within(table).getByRole('checkbox', { name: 'Reject UNIT-4' }));
    const meter = await screen.findByRole('img', {
      name: 'Available 37, Blocked as rejected 3',
    });
    expect(meter).toBeInTheDocument();
    expect(screen.getAllByText('Available 37').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Blocked as rejected 3').length).toBeGreaterThan(0);
  });

  it('#958 TC5 reuses the command id when the same partial release is sent again', async () => {
    const user = userEvent.setup();
    const api = newApi();
    const decide = vi
      .spyOn(api, 'decide')
      .mockRejectedValueOnce(new Error('network down'))
      .mockImplementation(MemoryQualityApi.prototype.decide.bind(api));
    renderScreen(api);
    await choosePartial(user);
    await user.type(screen.getByRole('textbox', { name: /Remarks/ }), 'Holes');
    await user.click(screen.getByRole('button', { name: 'Confirm partial release' }));
    await waitFor(() => {
      expect(decide).toHaveBeenCalledTimes(1);
    });
    await user.click(await screen.findByRole('button', { name: 'Confirm partial release' }));
    expect(await screen.findByText('Partly released')).toBeInTheDocument();
    expect(decide.mock.calls[1]?.[0].commandId).toBe(decide.mock.calls[0]?.[0].commandId);
  });

  it.each(['light', 'dark'] as const)('#958 TC1 has no axe violations in %s', async (scheme) => {
    const user = userEvent.setup();
    const { container } = render(
      <UiKitProvider timeZone="UTC" colorScheme={scheme}>
        <DispositionScreen
          api={newApi()}
          requestId={readyRequestSample.requestId}
          canDecide
          onDecided={vi.fn()}
          inspectionApi={inspectionReads(twoFailedRun)}
        />
      </UiKitProvider>,
    );
    await choosePartial(user);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
