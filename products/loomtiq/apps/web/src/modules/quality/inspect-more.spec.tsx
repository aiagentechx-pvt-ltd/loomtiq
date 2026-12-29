import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { qualityDecisionErrors, type InspectionRun } from '@loomtiq/contracts';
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

const row = {
  ...readyRequestSample,
  state: 'awaiting_decision' as const,
  unitCount: sampledRunSample.units.length,
};

const failedRun: InspectionRun = {
  ...sampledRunSample,
  lotResult: sampledRunSample.lotResult && { ...sampledRunSample.lotResult, verdict: 'fail' },
};

const passedRun: InspectionRun = {
  ...sampledRunSample,
  units: sampledRunSample.units.map((unit) => ({
    ...unit,
    score: unit.score && { ...unit.score, verdict: 'pass' },
  })),
};

const everyUnitJudged: InspectionRun = {
  ...sampledRunSample,
  units: sampledRunSample.units.map((unit) => ({
    ...unit,
    earlierResult: { round: 1, verdict: 'pass' },
  })),
};

function showScreen({ run = sampledRunSample, canApprove = false } = {}) {
  const api = new MemoryQualityApi([row]);
  const decide = vi.spyOn(api, 'decide');
  const onFollowUp = vi.fn();
  const inspectionApi: InspectionReads = {
    run: () => Promise.resolve(run),
    setup: () => Promise.resolve(samplingSample.setup),
  };
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <DispositionScreen
        api={api}
        inspectionApi={inspectionApi}
        requestId={row.requestId}
        canDecide
        canApprove={canApprove}
        onDecided={vi.fn()}
        onFollowUp={onFollowUp}
      />
    </UiKitProvider>,
  );
  return { decide, onFollowUp };
}

const holdChoice = async () => {
  // The choices are turned off until the inspection is read.
  await screen.findByText('Units inspected');
  return screen.getByRole('radio', { name: 'Hold and inspect more' });
};

async function askFor(count: string) {
  await userEvent.click(await holdChoice());
  const field = screen.getByRole('spinbutton', { name: /^Further units/ });
  await userEvent.clear(field);
  if (count !== '') await userEvent.type(field, count);
  await userEvent.click(screen.getByRole('button', { name: 'Ask for more units' }));
}

describe('hold and inspect more', () => {
  it('#2075 TC1 asks how many further units, and names how many are left', async () => {
    showScreen();
    await userEvent.click(await holdChoice());
    expect(screen.getByRole('spinbutton', { name: /^Further units/ })).toHaveAccessibleDescription(
      /At most 28/,
    );
  });

  it('#2075 TC2 sends the number, and the same command again after a lost answer', async () => {
    const { decide } = showScreen();
    decide.mockRejectedValueOnce(new Error('The server did not answer.'));
    await askFor('5');
    await waitFor(() => expect(decide).toHaveBeenCalledOnce());
    await userEvent.click(await screen.findByRole('button', { name: 'Ask for more units' }));
    await screen.findByText('On hold. A new inspection request asks for the further units.');
    const [first, second] = decide.mock.calls.map(([command]) => command);
    expect(first).toEqual({
      commandId: expect.any(String),
      requestId: row.requestId,
      expectedRequestVersion: row.version,
      action: 'inspect_more',
      furtherUnits: 5,
      reason: null,
    });
    expect(second).toEqual(first);
  });

  it('#2075 TC3 TC10 a failed lot needs a person who may approve, and the choice says so', async () => {
    showScreen({ run: failedRun });
    const choice = await holdChoice();
    expect(choice).toBeDisabled();
    expect(choice).toHaveAccessibleDescription(
      /Ask a quality lead who took no part in the inspection\./,
    );
  });

  it('#2075 TC3 a person who may approve can ask for more units of a failed lot', async () => {
    showScreen({ run: failedRun, canApprove: true });
    expect(await holdChoice()).toBeEnabled();
  });

  it('#2075 TC4 a person who took part is refused at the choice', async () => {
    const { decide } = showScreen({ run: failedRun, canApprove: true });
    const { code, message } = qualityDecisionErrors.secondPersonNeeded;
    decide.mockResolvedValueOnce({ ok: false, failure: { code, message } });
    await askFor('5');
    await waitFor(async () =>
      expect(await holdChoice()).toHaveAccessibleDescription(new RegExp(message)),
    );
    expect(screen.getByRole('button', { name: 'Ask for more units' })).toBeDisabled();
  });

  it('#2075 TC5 is off when every unit has a result', async () => {
    showScreen({ run: everyUnitJudged });
    const choice = await holdChoice();
    expect(choice).toBeDisabled();
    expect(choice).toHaveAccessibleDescription(/Every unit of the lot already has a result\./);
  });

  it('#2075 TC6 says that nothing moves, how many units are asked for, and that a request follows', async () => {
    showScreen();
    await userEvent.click(await holdChoice());
    await userEvent.type(screen.getByRole('spinbutton', { name: /^Further units/ }), '5');
    const effect = within(screen.getByRole('region', { name: 'What this changes' }));
    expect(effect.getByText('Nothing moves: 12.5 KG stays on hold.')).toBeVisible();
    expect(effect.getByText('5 further units are asked for.')).toBeVisible();
    expect(effect.getByText('A new inspection request follows this one.')).toBeVisible();
    expect(effect.queryByText('Stock status changes in inventory')).toBeNull();
  });

  it('#2075 TC7 offers the new request once it is made', async () => {
    const { decide, onFollowUp } = showScreen();
    await askFor('5');
    await userEvent.click(await screen.findByRole('button', { name: 'Open the new request' }));
    const outcome = await decide.mock.results[0]?.value;
    expect(onFollowUp).toHaveBeenCalledExactlyOnceWith(outcome.result.followUpRequestId);
  });

  it.each(['0', '', '29'])(
    '#2075 TC8 refuses "%s" before sending, and names the most',
    async (count) => {
      const { decide } = showScreen();
      await askFor(count);
      expect(await screen.findByText('Enter a whole number from 1 to 28.')).toBeVisible();
      expect(decide).not.toHaveBeenCalled();
    },
  );

  it('#2075 TC9 a release after looking at the choice is sent as before', async () => {
    const { decide } = showScreen({ run: passedRun });
    await userEvent.click(await holdChoice());
    await userEvent.type(screen.getByRole('spinbutton', { name: /^Further units/ }), '5');
    await userEvent.click(screen.getByRole('radio', { name: 'Release the lot' }));
    expect(screen.queryByRole('spinbutton', { name: /^Further units/ })).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Release' }));
    await waitFor(() => expect(decide).toHaveBeenCalledOnce());
    expect(decide.mock.calls[0]?.[0]).toEqual({
      commandId: expect.any(String),
      requestId: row.requestId,
      expectedRequestVersion: row.version,
      action: 'release',
      unitActions: [],
      reason: null,
    });
  });
});
