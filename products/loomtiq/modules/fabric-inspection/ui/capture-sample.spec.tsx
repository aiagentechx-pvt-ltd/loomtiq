import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { sampleErrors, type InspectionUnitView } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { FourPointCaptureScreen } from './capture-screen';
import { sampleOfThree, sampleRequestId, SampleCaptureApi } from './capture.sample';

afterEach(cleanup);

const sampledApi = () => new SampleCaptureApi('Roll', sampleOfThree);

function renderScreen(
  api: SampleCaptureApi,
  props: { canCapture?: boolean; touch?: boolean } = {},
) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <FourPointCaptureScreen
        api={api}
        requestId={sampleRequestId}
        canCapture
        onFinished={vi.fn()}
        {...props}
      />
    </UiKitProvider>,
  );
}

function changeFirstUnit(api: SampleCaptureApi, change: Partial<InspectionUnitView>) {
  api.replaceRun((run) => ({
    ...run,
    units: run.units.map((unit, index) => (index === 0 ? { ...unit, ...change } : unit)),
  }));
}

const listedRolls = () =>
  screen.getAllByRole('button', { name: /^R-\d{4}$/ }).map((button) => button.textContent);

const rowOf = (label: string) => {
  const row = screen.getByText(label, { selector: 'button *, s' }).closest('div');
  if (!(row instanceof HTMLElement)) throw new Error(`No row for ${label}.`);
  return within(row);
};

async function takeOutFirst(reason: string) {
  await userEvent.click(await screen.findByRole('button', { name: 'Take out' }));
  const [dialog] = (await screen.findAllByRole('dialog')).slice(-1);
  if (dialog === undefined) throw new Error('No dialog opened.');
  await userEvent.click(within(dialog).getByRole('combobox'));
  await userEvent.click(await screen.findByText(reason));
  await userEvent.click(within(dialog).getByRole('button', { name: 'Take out' }));
  await screen.findByText('R-0061 takes its place.');
  await userEvent.click(within(dialog).getByText('Close'));
}

async function scan(label: string) {
  await userEvent.type(
    await screen.findByRole('textbox', { name: 'Scan the label' }),
    `${label}{Enter}`,
  );
}

describe('the sample in the unit picker', () => {
  it('#2072 TC1 lists the sample first with chips and states, and the other rolls behind a button', async () => {
    renderScreen(sampledApi());
    expect(await screen.findByText('Sample 3 of 6 · plan: 10 percent, minimum 3')).toBeVisible();
    expect(screen.getByText('0 of 3 finished')).toBeVisible();
    expect(listedRolls()).toEqual(['R-0051', 'R-0054', 'R-0058']);
    expect(rowOf('R-0054').getByText('In the sample by the plan')).toBeVisible();
    expect(rowOf('R-0054').getByText('Open')).toBeVisible();

    await userEvent.click(screen.getByRole('button', { name: 'Show other units (3)' }));
    expect(screen.getByRole('button', { name: 'Hide other units (3)' })).toBeVisible();
    expect(listedRolls()).toHaveLength(6);
    expect(rowOf('R-0066').getByText('Not in the sample')).toBeVisible();
  });

  it('#2072 TC2 a scan picks a roll outside the sample, which joins with its first reading', async () => {
    renderScreen(sampledApi());
    await scan('R-0066');
    expect(await screen.findByText('Roll R-0066 · 6 of 6')).toBeVisible();
    expect(rowOf('R-0066').getByText('Not in the sample')).toBeVisible();

    await userEvent.type(screen.getByRole('textbox', { name: /^Actual length/ }), '91.0');
    await userEvent.tab();
    expect(await screen.findByText('Added by the inspector')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Show other units (2)' })).toBeVisible();
  });

  it('#2072 TC3 TC4 a roll taken out is struck through and cannot be picked, and its replacement is listed', async () => {
    const api = sampledApi();
    renderScreen(api);
    await takeOutFirst('Damaged');
    expect(api.removals).toHaveLength(1);
    expect(await screen.findByText('Taken out: Damaged')).toBeVisible();
    expect(screen.getByText('R-0051', { selector: 's' })).toBeVisible();
    expect(listedRolls()).toEqual(['R-0054', 'R-0058', 'R-0061']);
    expect(screen.getByText('Roll R-0054 · 2 of 6')).toBeVisible();

    await scan('R-0051');
    expect(await screen.findByText('Roll R-0051 was taken out of the sample.')).toBeVisible();
    expect(screen.getByText('Roll R-0054 · 2 of 6')).toBeVisible();
  });

  it.each([
    {
      why: 'finished',
      change: { state: 'finished' as const },
      refusal: sampleErrors.unitHasResult,
    },
    {
      why: 'flagged at receiving',
      change: { sampleOrigin: 'flag' as const },
      refusal: sampleErrors.unitJoinedByRule,
    },
    {
      why: 'added after a failed roll',
      change: { sampleOrigin: 'failed_unit' as const },
      refusal: sampleErrors.unitJoinedByRule,
    },
  ])('#2072 TC5 says why a roll that is $why cannot be taken out', async ({ change, refusal }) => {
    const api = sampledApi();
    changeFirstUnit(api, change);
    renderScreen(api);
    const takeOut = await screen.findByRole('button', { name: 'Take out' });
    expect(takeOut).toBeDisabled();
    expect(takeOut).toHaveAccessibleDescription(refusal.message);
  });

  it('#2072 TC5 a roll with a reading cannot be taken out', async () => {
    renderScreen(sampledApi());
    await userEvent.type(await screen.findByRole('textbox', { name: /^Actual length/ }), '91.0');
    await userEvent.tab();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Take out' })).toBeDisabled());
  });

  it('#2072 TC6 an inspection without a sample lists every roll as before', async () => {
    renderScreen(new SampleCaptureApi());
    await screen.findByText('Roll R-0051 · 1 of 6');
    expect(listedRolls()).toHaveLength(6);
    expect(screen.queryByRole('button', { name: /other units/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Take out' })).toBeNull();
    expect(screen.queryByText('Not in the sample')).toBeNull();
  });

  it('#2072 TC7 says that a skipped plan has no sample, and lists every roll', async () => {
    const api = sampledApi();
    api.replaceRun((run) => ({
      ...run,
      units: run.units.map((unit) => ({ ...unit, sampleOrigin: null })),
      sample: run.sample && { ...run.sample, skipped: true, targetSize: 0, lots: [] },
    }));
    renderScreen(api);
    expect(await screen.findByText('No sample: this request has no handling units')).toBeVisible();
    expect(listedRolls()).toHaveLength(6);
    expect(screen.queryByRole('button', { name: 'Take out' })).toBeNull();
  });

  it('#2072 TC8 the tablet picker shows the same list and takes a roll out', async () => {
    renderScreen(sampledApi(), { touch: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Pick a roll' }));
    await screen.findByText('Sample 3 of 6 · plan: 10 percent, minimum 3');
    expect(listedRolls()).toEqual(['R-0051', 'R-0054', 'R-0058']);
    await takeOutFirst('Not found');
    expect(await screen.findByText('Taken out: Not found')).toBeInTheDocument();
  });

  it('#2072 TC9 a person who cannot capture is not offered to take a roll out', async () => {
    renderScreen(sampledApi(), { canCapture: false });
    await screen.findByText('0 of 3 finished');
    expect(screen.queryByRole('button', { name: 'Take out' })).toBeNull();
  });

  it('#2072 finishing a roll goes on to the next open roll of the sample', async () => {
    const api = sampledApi();
    api.replaceRun((run) => ({
      ...run,
      units: run.units.map((unit, index) =>
        index === 0
          ? { ...unit, missingCharacteristics: [] }
          : { ...unit, sampleOrigin: index === 5 ? 'plan' : null },
      ),
    }));
    renderScreen(api);
    await userEvent.click(await screen.findByRole('button', { name: 'Finish roll and scan next' }));
    expect(await screen.findByText('Roll R-0066 · 6 of 6')).toBeVisible();
  });

  it('#2072 goes on to the roll that joined the sample because the finished one failed', async () => {
    const api = sampledApi();
    changeFirstUnit(api, { missingCharacteristics: [] });
    const finishUnit = api.finishUnit.bind(api);
    vi.spyOn(api, 'finishUnit').mockImplementation(async (command) => {
      const answer = await finishUnit(command);
      api.replaceRun((run) => ({
        ...run,
        units: run.units.map((unit) =>
          unit.label === 'R-0061'
            ? { ...unit, sampleOrigin: 'failed_unit' }
            : { ...unit, sampleOrigin: unit.state === 'finished' ? 'plan' : null },
        ),
      }));
      return answer;
    });
    renderScreen(api);
    await userEvent.click(await screen.findByRole('button', { name: 'Finish roll and scan next' }));
    expect(await screen.findByText('Roll R-0061 · 4 of 6')).toBeVisible();
  });

  it('#2072 counts the rolls still to go in the sample, not in the lot', async () => {
    renderScreen(sampledApi());
    expect(await screen.findByText('3 to go')).toBeVisible();
  });
});

describe('a further round', () => {
  /** Round 2 of a lot whose first two rolls an earlier round judged. */
  function furtherRoundApi(plan: typeof sampleOfThree | null) {
    const api = new SampleCaptureApi('Roll', plan);
    api.replaceRun((run) => ({
      ...run,
      round: 2,
      furtherUnits: 3,
      units: run.units.map((unit, index) =>
        index < 2 ? { ...unit, earlierResult: { round: 1, verdict: 'pass' } } : unit,
      ),
    }));
    return api;
  }

  it('#2072 opens on a roll that no earlier round judged, and says how many were asked for', async () => {
    renderScreen(furtherRoundApi(null));
    expect(await screen.findByText('Roll R-0058 · 3 of 6')).toBeVisible();
    expect(screen.getByText('Round 2: 3 further units asked for')).toBeVisible();
    expect(screen.getByText('Inspected in an earlier round: R-0051, R-0054')).toBeVisible();
    expect(listedRolls()).toEqual(['R-0058', 'R-0061', 'R-0063', 'R-0066']);
    expect(screen.getByText('4 to go')).toBeVisible();
  });

  it('#2072 a scan does not pick a roll that an earlier round judged', async () => {
    renderScreen(furtherRoundApi(null));
    await scan('R-0051');
    expect(
      await screen.findByText(
        'Roll R-0051 was inspected in an earlier round, so it is not inspected again.',
      ),
    ).toBeVisible();
    expect(screen.getByText('Roll R-0058 · 3 of 6')).toBeVisible();
  });

  it('#2072 leaves the judged rolls out of the sample and of the other rolls', async () => {
    const api = furtherRoundApi(sampleOfThree);
    api.replaceRun((run) => ({
      ...run,
      units: run.units.map((unit) => ({ ...unit, sampleOrigin: null })),
    }));
    renderScreen(api);
    expect(await screen.findByText('Roll R-0058 · 3 of 6')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Show other units (4)' })).toBeVisible();
    expect(listedRolls()).toEqual(['R-0058']);
  });
});
