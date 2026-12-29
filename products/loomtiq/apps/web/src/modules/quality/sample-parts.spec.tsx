import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleErrors, type InspectionRun, type InspectionUnitView } from '@loomtiq/contracts';
import {
  MemoryInspectionApi,
  SampleChip,
  samplingSample,
  TakeOutUnitButton,
} from '@loomtiq/quality/ui';
import { newCommandId } from '@loomtiq/ui/form';
import { UiKitProvider } from '@loomtiq/ui/shell';

const requestId = '0199b2a0-7c31-7abc-8def-010000000001';
const { unitRemovalReasons } = samplingSample.setup;

afterEach(cleanup);

async function startedRun(api: MemoryInspectionApi): Promise<InspectionRun> {
  await api.startInspection({
    commandId: newCommandId(),
    businessDate: '2026-12-01',
    requestId,
    expectedRequestVersion: 1,
    standardCode: 'standard_a',
  });
  const run = await api.run(requestId);
  if (run === null) throw new Error('The inspection did not start.');
  return run;
}

function firstUnit(run: InspectionRun): InspectionUnitView {
  const [unit] = run.units;
  if (unit === undefined) throw new Error('The inspection has no unit.');
  return unit;
}

function show(part: React.ReactNode) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      {part}
    </UiKitProvider>,
  );
}

interface TakeOutSetup {
  reasons?: typeof unitRemovalReasons;
  change?: Partial<InspectionUnitView>;
}

async function showTakeOut({ reasons = unitRemovalReasons, change }: TakeOutSetup = {}) {
  const api = new MemoryInspectionApi(samplingSample);
  const removeSampleUnit = vi.spyOn(api, 'removeSampleUnit');
  const run = await startedRun(api);
  const unit = { ...firstUnit(run), ...change };
  const refresh = vi.fn(() => Promise.resolve());
  const view = show(
    <TakeOutUnitButton
      api={api}
      run={run}
      unit={unit}
      reasons={reasons}
      disabled={false}
      refresh={refresh}
    />,
  );
  return { ...view, api, run, unit, refresh, removeSampleUnit };
}

const takeOutButton = () => screen.getByRole('button', { name: 'Take out' });

async function openDialog() {
  await userEvent.click(takeOutButton());
  return within(await screen.findByRole('dialog'));
}

async function chooseReason(reason: string) {
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('combobox'));
  await userEvent.click(await screen.findByText(reason));
}

/** After a command the button's name can still start with its loading icon's. */
async function confirm() {
  const dialog = within(screen.getByRole('dialog'));
  await userEvent.click(dialog.getByRole('button', { name: /Take out$/ }));
}

describe('where a unit came from', () => {
  it.each([
    ['plan', 'In the sample by the plan'],
    ['flag', 'Flagged at receiving'],
    ['failed_unit', 'Added after a failed unit'],
    ['inspector', 'Added by the inspector'],
    [null, 'Not in the sample'],
  ] as const)('#2071 TC1 TC8 a unit with the origin %s says "%s"', async (sampleOrigin, words) => {
    const run = await startedRun(new MemoryInspectionApi(samplingSample));
    show(<SampleChip run={run} unit={{ ...firstUnit(run), sampleOrigin }} />);
    expect(screen.getByText(words)).toBeVisible();
  });

  it('#2071 TC1 a unit taken out says why', async () => {
    const run = await startedRun(new MemoryInspectionApi(samplingSample));
    const removal = {
      reasonCode: 'damaged',
      reason: 'Damaged',
      recordedBy: 'Sample Inspector',
      recordedAt: '2026-12-01T08:00:00.000Z',
    };
    show(<SampleChip run={run} unit={{ sampleOrigin: null, removal }} />);
    expect(screen.getByText('Taken out: Damaged')).toBeVisible();
  });

  it('#2071 TC2 an inspection without a sample shows no chip', async () => {
    const run = await startedRun(new MemoryInspectionApi());
    show(<SampleChip run={run} unit={firstUnit(run)} />);
    expect(run.sample).toBeNull();
    expect(screen.queryByText('Not in the sample')).toBeNull();
  });
});

describe('taking a unit out of the sample', () => {
  it('#2071 TC3 lists the reasons of the pack', async () => {
    await showTakeOut();
    const dialog = await openDialog();
    expect(dialog.getByRole('button', { name: 'Take out' })).toBeDisabled();
    await userEvent.click(dialog.getByRole('combobox'));
    expect(await screen.findByText('Not found')).toBeInTheDocument();
    expect(screen.getByText('Damaged')).toBeInTheDocument();
  });

  it('#2071 TC3 is off and says so when the pack lists no reason', async () => {
    await showTakeOut({ reasons: [] });
    expect(takeOutButton()).toBeDisabled();
    expect(takeOutButton()).toHaveAccessibleDescription(
      'No reasons for taking a unit out are set up.',
    );
  });

  it.each<[string, Partial<InspectionUnitView>, string]>([
    ['finished', { state: 'finished' }, sampleErrors.unitHasResult.message],
    ['flagged at receiving', { sampleOrigin: 'flag' }, sampleErrors.unitJoinedByRule.message],
    [
      'added after a failure',
      { sampleOrigin: 'failed_unit' },
      sampleErrors.unitJoinedByRule.message,
    ],
  ])(
    "#2071 TC3 is off for a unit that is %s, with the server's words",
    async (_name, change, words) => {
      await showTakeOut({ change });
      expect(takeOutButton()).toBeDisabled();
      expect(takeOutButton()).toHaveAccessibleDescription(words);
    },
  );

  it('#2071 TC4 TC7 names the unit that joined, and reads the run again on Close', async () => {
    const { api, run, refresh } = await showTakeOut();
    await openDialog();
    await chooseReason('Not found');
    await confirm();
    expect(await screen.findByText('Unit 1 is out of the sample.')).toBeInTheDocument();
    expect(screen.getByText('Unit 5 takes its place.')).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();

    await userEvent.click(within(screen.getByRole('dialog')).getByText('Close'));
    expect(refresh).toHaveBeenCalledOnce();
    const after = await api.run(run.requestId);
    expect(after?.units[0]).toMatchObject({ sampleOrigin: null, removal: { reason: 'Not found' } });
    expect(after?.units[4]?.sampleOrigin).toBe('plan');
    expect(after?.sample?.unitsInSample).toBe(4);
  });

  it('#2071 TC4 a retry after a lost answer sends the same command again', async () => {
    const { removeSampleUnit } = await showTakeOut();
    removeSampleUnit.mockRejectedValueOnce(new Error('The server did not answer.'));
    await openDialog();
    await chooseReason('Damaged');
    await confirm();
    expect(await screen.findByText(/^Not saved\./)).toBeInTheDocument();
    await confirm();
    await screen.findByText('Unit 5 takes its place.');
    const [first, second] = removeSampleUnit.mock.calls.map(([command]) => command);
    expect(first?.commandId).toBeTruthy();
    expect(second).toEqual(first);
  });

  it("#2071 TC5 shows a refusal in the server's words and stays open", async () => {
    const { removeSampleUnit } = await showTakeOut();
    removeSampleUnit.mockResolvedValueOnce({ ok: false, failure: sampleErrors.unitHasResult });
    await openDialog();
    await chooseReason('Damaged');
    await confirm();
    expect(await screen.findByText(sampleErrors.unitHasResult.message)).toBeInTheDocument();
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('#2071 TC4 stays open while the answer is not there yet, and then names the replacement', async () => {
    const { api, removeSampleUnit } = await showTakeOut();
    let letAnswerCome = () => {};
    const answerMayCome = new Promise<void>((resolve) => {
      letAnswerCome = resolve;
    });
    removeSampleUnit.mockImplementationOnce(async (command) => {
      await answerMayCome;
      return MemoryInspectionApi.prototype.removeSampleUnit.call(api, command);
    });
    await openDialog();
    await chooseReason('Not found');
    await confirm();
    await userEvent.keyboard('{Escape}');
    letAnswerCome();
    expect(await screen.findByText('Unit 5 takes its place.')).toBeInTheDocument();
  });

  it('#2071 TC8 opens and closes with the keyboard and gives the focus back', async () => {
    const { container, removeSampleUnit } = await showTakeOut();
    const opener = takeOutButton();
    opener.focus();
    await userEvent.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog');
    await userEvent.keyboard('{Escape}');
    // The browser ends the closing animation; jsdom has none.
    await waitFor(() => {
      fireEvent.animationEnd(dialog);
      expect(opener).toHaveFocus();
    });
    expect(removeSampleUnit).not.toHaveBeenCalled();
    expect((await axe.run(container)).violations).toEqual([]);
  });
});
