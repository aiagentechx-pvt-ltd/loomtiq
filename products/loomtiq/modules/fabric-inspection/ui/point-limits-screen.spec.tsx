import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StandardLimits } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { LimitsOutcome } from './http-point-limits-api';
import { PointLimitsScreen } from './point-limits-screen';
import {
  sampleOwnLimits,
  samplePackLimits,
  samplePlannedLimits,
  SamplePointLimitsApi,
} from './point-limits.sample';

afterEach(cleanup);

async function openScreen(limits: Partial<StandardLimits> = {}, canEdit = true) {
  const api = new SamplePointLimitsApi({ ...samplePackLimits, ...limits });
  const save = vi.spyOn(api, 'save');
  const clear = vi.spyOn(api, 'clear');
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <PointLimitsScreen api={api} canEdit={canEdit} />
    </UiKitProvider>,
  );
  await screen.findByRole('table', { name: samplePackLimits.label });
  return { api, save, clear, user: userEvent.setup() };
}

const cellsOf = (limitName: string) =>
  within(screen.getByRole('row', { name: new RegExp(`^${limitName}`) }))
    .getAllByRole('cell')
    .slice(1)
    .map((cell) => cell.textContent);
const passField = () => screen.getByRole('textbox', { name: /A roll passes up to/ });
const toleranceField = () => screen.getByRole('textbox', { name: /within tolerance up to/ });
const saveButton = () => screen.getByRole('button', { name: 'Save limits' });

/** Opens the date picker and picks the day by its YYYY-MM-DD title. */
async function chooseStart(day: string) {
  await userEvent.click(screen.getByLabelText(/Applies from/));
  fireEvent.click(await screen.findByTitle(day));
}

function refusal(code: string, fields?: { field: string; message: string }[]): LimitsOutcome {
  return { ok: false, failure: { code, message: `Refused with ${code}.`, fields } };
}

describe('the point limits screen', () => {
  it("#1222 TC17 shows the standard value beside the tenant's own limit", async () => {
    await openScreen({ current: sampleOwnLimits });
    expect(cellsOf('A roll passes up to')).toEqual(['28', 'Yours 24']);
    expect(cellsOf('A roll is within tolerance up to')).toEqual(['40', '40']);
    expect(cellsOf('Lot average up to')).toEqual(['20', 'Yours 18.5']);
  });

  it('#1222 TC17 saves only the limits that were typed, from today', async () => {
    const { save, user } = await openScreen();
    expect(saveButton()).toBeDisabled();
    await user.type(passField(), '24.5');
    await user.click(saveButton());
    expect(save).toHaveBeenCalledWith('four_point_woven', {
      commandId: expect.any(String),
      limits: { unit_pass: '24.5' },
      validFrom: '2026-12-24',
      version: null,
    });
    expect(await screen.findByText('Yours')).toBeInTheDocument();
    expect(cellsOf('A roll passes up to')).toEqual(['28', 'Yours 24.5']);
  });

  it.each(['0', '28,5', 'abc', '015', '28.'])(
    '#1222 TC17 names %s as no number above zero and sends nothing',
    async (typed) => {
      const { save, user } = await openScreen();
      await user.type(passField(), typed);
      await user.click(saveButton());
      expect(screen.getByText('Enter a number above 0, such as 28 or 28.5.')).toBeInTheDocument();
      expect(save).not.toHaveBeenCalled();
    },
  );

  it('#1222 TC17 plans limits from the day that was chosen', async () => {
    const { save, user } = await openScreen();
    await user.type(passField(), '24');
    await chooseStart('2026-12-28');
    await user.click(saveButton());
    expect(save.mock.calls[0]?.[1]).toMatchObject({ validFrom: '2026-12-28' });
    expect(await screen.findByRole('columnheader', { name: 'From 28 Dec 2026' })).toBeVisible();
    expect(screen.getByText('The point limits are saved.')).toBeInTheDocument();
  });

  it('#1222 TC17 shows why the server refused the start date at the date, and keeps the entry', async () => {
    const { save, user } = await openScreen();
    save.mockResolvedValueOnce(
      refusal('WRITE-001', [{ field: 'validFrom', message: 'The date cannot be in the past.' }]),
    );
    await user.type(passField(), '24');
    await chooseStart('2026-12-01');
    await user.click(saveButton());
    expect(await screen.findAllByText('The date cannot be in the past.')).toHaveLength(1);
    expect(passField()).toHaveValue('24');
    expect(screen.queryByRole('button', { name: 'Reload the limits' })).toBeNull();
  });

  it('#1222 TC17 drops an old refusal when the next save stops at a limit', async () => {
    const { save, user } = await openScreen();
    save.mockResolvedValueOnce(
      refusal('WRITE-001', [{ field: 'validFrom', message: 'The date cannot be in the past.' }]),
    );
    await user.type(passField(), '24');
    await chooseStart('2026-12-01');
    await user.click(saveButton());
    await screen.findByText('The date cannot be in the past.');
    await user.type(passField(), 'x');
    await user.click(saveButton());
    expect(screen.getByText('Enter a number above 0, such as 28 or 28.5.')).toBeInTheDocument();
    expect(screen.queryByText('The date cannot be in the past.')).toBeNull();
  });

  it('#1222 TC17 refuses a pass limit that reaches the standard tolerance limit', async () => {
    const { save, user } = await openScreen();
    await user.type(passField(), '40');
    await user.click(saveButton());
    expect(passField()).toHaveAccessibleDescription(/Enter less than the tolerance limit\./);
    expect(save).not.toHaveBeenCalled();
  });

  it('#1222 TC17 refuses a tolerance limit under the standard pass limit', async () => {
    const { save, user } = await openScreen();
    await user.type(toleranceField(), '20');
    await user.click(saveButton());
    expect(toleranceField()).toHaveAccessibleDescription(/Enter more than the pass limit\./);
    expect(save).not.toHaveBeenCalled();
  });

  it('#1222 TC17 shows a limit the server refused at its field', async () => {
    const { save, user } = await openScreen();
    save.mockResolvedValueOnce(
      refusal('WRITE-001', [{ field: 'limits.unit_pass', message: 'Not above the band before.' }]),
    );
    await user.type(passField(), '30');
    await user.click(saveButton());
    await screen.findByText(
      'This limit was not accepted. It is too high or does not fit the other limits.',
    );
    expect(passField()).toHaveAccessibleDescription(/not accepted/);
    expect(screen.queryByText('Not above the band before.')).toBeNull();
  });

  it('#1222 TC17 offers to read the limits again after somebody else changed them', async () => {
    const { api, save, user } = await openScreen();
    save.mockResolvedValueOnce(refusal('WRITE-003'));
    const read = vi.spyOn(api, 'read');
    await user.type(passField(), '30');
    await user.click(saveButton());
    await user.click(await screen.findByRole('button', { name: 'Reload the limits' }));
    expect(read).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('textbox', { name: /A roll passes up to/ })).toHaveValue('');
  });

  it('#1222 TC17 offers to read the limits again when a start that fits them is refused', async () => {
    const { save, user } = await openScreen();
    save.mockResolvedValueOnce(
      refusal('WRITE-001', [{ field: 'validFrom', message: 'Before the current value starts.' }]),
    );
    await user.type(passField(), '24');
    await user.click(saveButton());
    expect(await screen.findByRole('button', { name: 'Reload the limits' })).toBeInTheDocument();
    expect(screen.queryByText('Before the current value starts.')).toBeNull();
  });

  it.each([
    ['WRITE-001', [{ field: 'endsOn', message: 'Before the current value starts.' }]],
    ['WRITE-002', undefined],
  ])('#1222 TC17 offers to read the limits again when %s refuses a clear', async (code, fields) => {
    const { clear, user } = await openScreen({ current: sampleOwnLimits });
    clear.mockResolvedValueOnce(refusal(code, fields));
    await user.click(screen.getByRole('button', { name: 'Use the standard values from today' }));
    expect(await screen.findByRole('button', { name: 'Reload the limits' })).toBeInTheDocument();
  });

  it('#1222 TC17 sends the same change again when its answer was lost', async () => {
    const { save, user } = await openScreen();
    save.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await user.type(passField(), '24');
    await user.click(saveButton());
    const sendAgain = await screen.findByRole('button', { name: 'Send again' });
    expect(passField()).toBeDisabled();
    await user.click(sendAgain);
    await screen.findByText('Yours');
    expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
  });

  it('#1222 TC17 returns to the standard values from today', async () => {
    const { clear, user } = await openScreen({ current: sampleOwnLimits });
    await user.click(screen.getByRole('button', { name: 'Use the standard values from today' }));
    expect(clear).toHaveBeenCalledWith('four_point_woven', {
      commandId: expect.any(String),
      version: sampleOwnLimits.version,
    });
    await vi.waitFor(() => {
      expect(cellsOf('A roll passes up to')).toEqual(['28', '28']);
    });
  });

  it('#1222 TC17 shows a planned change, and offers a new one only once it is cancelled', async () => {
    const { clear, user } = await openScreen({
      current: sampleOwnLimits,
      planned: samplePlannedLimits,
    });
    expect(screen.getByRole('columnheader', { name: /^From 0?4 Jan 2027$/ })).toBeInTheDocument();
    expect(cellsOf('A roll passes up to')).toEqual(['28', 'Yours 24', 'Yours 22']);
    expect(screen.queryByRole('button', { name: 'Save limits' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Cancel the change' }));
    expect(clear).toHaveBeenCalledWith('four_point_woven', {
      commandId: expect.any(String),
      version: samplePlannedLimits.version,
      endsOn: samplePlannedLimits.validFrom,
    });
    expect(await screen.findByRole('button', { name: 'Save limits' })).toBeInTheDocument();
  });

  it('#1222 TC17 does not cancel a planned change that has started since it was read', async () => {
    const planned = { current: sampleOwnLimits, planned: samplePlannedLimits };
    const { api, clear, user } = await openScreen(planned);
    vi.spyOn(api, 'read').mockResolvedValueOnce({
      ...samplePackLimits,
      current: samplePlannedLimits,
    });
    await user.click(screen.getByRole('button', { name: 'Cancel the change' }));
    expect(await screen.findByRole('button', { name: 'Reload the limits' })).toBeInTheDocument();
    expect(clear).not.toHaveBeenCalled();
  });

  it('#1222 TC17 does not cancel a planned change it could not read again', async () => {
    const { api, clear, user } = await openScreen({ planned: samplePlannedLimits });
    vi.spyOn(api, 'read').mockRejectedValueOnce(new Error('offline'));
    await user.click(screen.getByRole('button', { name: 'Cancel the change' }));
    expect(await screen.findByText('The point limits could not be loaded.')).toBeInTheDocument();
    expect(clear).not.toHaveBeenCalled();
  });

  it('#1222 TC17 only shows the limits to a person who may not change them', async () => {
    await openScreen({ planned: samplePlannedLimits }, false);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Cancel the change' })).toBeNull();
  });
});
