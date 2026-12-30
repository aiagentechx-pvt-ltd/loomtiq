import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { SamplingPlan, StandardSamplingNumbers } from '@loomtiq/contracts';
import {
  MemorySamplingNumbersApi,
  sampledStandardsSample,
  samplingNumbersSample,
  StandardsScreen,
  type SamplingNumbersOutcome,
} from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const { current: ownNumbers, asOf } = samplingNumbersSample;
const plannedNumbers = {
  numbers: { percentage: '20', minimum: 5 },
  validFrom: '2027-01-04',
  validTo: null,
  version: 3,
};

/** The sample setup, with another plan for its first standard when a test needs one. */
function setupWith(plan?: Partial<SamplingPlan>) {
  const [first, ...others] = sampledStandardsSample.standards;
  if (!first?.sampling) throw new Error('The first sample standard has no plan.');
  const sampling = plan === undefined ? first.sampling : { ...first.sampling, ...plan };
  return { ...sampledStandardsSample, standards: [{ ...first, sampling }, ...others] };
}

interface FormOptions {
  numbers?: Partial<StandardSamplingNumbers>;
  plan?: Partial<SamplingPlan>;
  canEdit?: boolean;
}

/** Opens the page on Standard A. The tenant has no numbers of its own unless a test gives some. */
async function openForm(
  { numbers, plan, canEdit = true }: FormOptions = {},
  shownFirst: string | RegExp = 'Selection',
) {
  const samplingNumbers = new MemorySamplingNumbersApi({
    ...samplingNumbersSample,
    current: null,
    ...numbers,
  });
  const read = vi.spyOn(samplingNumbers, 'read');
  const save = vi.spyOn(samplingNumbers, 'save');
  const clear = vi.spyOn(samplingNumbers, 'clear');
  render(
    <UiKitProvider timeZone="UTC">
      <StandardsScreen
        api={{ setup: () => Promise.resolve(setupWith(plan)) }}
        samplingNumbers={samplingNumbers}
        canEditSamplingNumbers={canEdit}
      />
    </UiKitProvider>,
  );
  await screen.findByText(shownFirst);
  return { read, save, clear, user: userEvent.setup() };
}

const percentageField = () => screen.getByRole('textbox', { name: /^Percentage(?! after)/ });
const minimumField = () => screen.getByRole('textbox', { name: /^Minimum/ });
const saveButton = () => screen.getByRole('button', { name: 'Save numbers' });
const flagSwitch = () => screen.getByRole('switch', { name: 'Flagged units join the sample' });
const fieldNames = () =>
  screen.getAllByRole('textbox').map((field) => field.getAttribute('name') ?? field.id);

/** Opens the date picker and picks the day by its YYYY-MM-DD title. */
async function chooseStart(day: string) {
  await userEvent.click(screen.getByLabelText(/Applies from/));
  fireEvent.click(await screen.findByTitle(day));
}

function refusal(
  code: string,
  fields?: { field: string; message: string }[],
): SamplingNumbersOutcome {
  return { ok: false, failure: { code, message: `Refused with ${code}.`, fields } };
}

describe('form for the numbers of a sampling plan', () => {
  it('#2080 TC1 offers the numbers of a percentage plan and the switch', async () => {
    await openForm();

    expect(fieldNames()).toEqual(
      expect.arrayContaining(['percentage', 'minimum', 'maximum', 'raisedPercentage']),
    );
    expect(fieldNames()).not.toContain('fixedCount');
    expect(flagSwitch()).toBeChecked();
  });

  it('#2080 TC1 offers only the count of a fixed plan and the switch', async () => {
    await openForm({
      plan: {
        method: 'fixed',
        percentage: undefined,
        minimum: undefined,
        fixedCount: 5,
        onUnitFail: { action: 'none' },
      },
    });

    expect(fieldNames()).toContain('fixedCount');
    for (const name of ['percentage', 'minimum', 'maximum', 'raisedPercentage']) {
      expect(fieldNames()).not.toContain(name);
    }
    expect(flagSwitch()).toBeInTheDocument();
  });

  it('#2080 TC2 sends one command with no version, the start date and a command id', async () => {
    const { save, user } = await openForm();

    await user.type(percentageField(), '15');
    await user.click(saveButton());

    expect(save).toHaveBeenCalledExactlyOnceWith('standard_a', {
      commandId: expect.any(String),
      numbers: { percentage: '15' },
      validFrom: asOf,
      version: null,
    });
    expect(await screen.findByText('15 · Set for your company (standard value 10)')).toBeVisible();
    expect(screen.getByText('The sampling numbers are saved.')).toBeInTheDocument();
  });

  it('#2080 TC2 sends the same command again when its answer was lost', async () => {
    const { save, user } = await openForm();
    save.mockRejectedValueOnce(new TypeError('Failed to fetch'));

    await user.type(percentageField(), '15');
    await user.click(saveButton());
    const sendAgain = await screen.findByRole('button', { name: 'Send again' });
    expect(percentageField()).toBeDisabled();
    await user.click(sendAgain);

    await screen.findByText(/Set for your company/);
    expect(save.mock.calls[1]).toEqual(save.mock.calls[0]);
  });

  it('#2080 TC3 shows what the server refused in its words at the field', async () => {
    const { save, user } = await openForm();
    save.mockResolvedValueOnce(
      refusal('WRITE-001', [{ field: 'numbers.minimum', message: 'The minimum 9 is too high.' }]),
    );

    await user.type(minimumField(), '9');
    await user.click(saveButton());

    await screen.findByText('The minimum 9 is too high.');
    expect(minimumField()).toHaveAccessibleDescription(/The minimum 9 is too high\./);
    expect(minimumField()).toHaveValue('9');
  });

  it('#2080 TC3 shows a refusal about a field that is not on the form above the form', async () => {
    const { save, user } = await openForm();
    save.mockResolvedValueOnce(
      refusal('WRITE-001', [{ field: 'numbers.fixedCount', message: 'No fixed count here.' }]),
    );

    await user.type(minimumField(), '9');
    await user.click(saveButton());

    expect(await screen.findByText('No fixed count here.')).toBeInTheDocument();
  });

  it('#2080 TC8 leaves out a number set earlier that the plan no longer has', async () => {
    const { save, user } = await openForm(
      {
        plan: { onUnitFail: { action: 'none' } },
        numbers: {
          current: {
            validFrom: '2026-11-01',
            validTo: null,
            version: 2,
            numbers: { percentage: '15', raisedPercentage: '50' },
          },
        },
      },
      /^The numbers your company set no longer fit/,
    );

    await user.click(saveButton());

    expect(save.mock.calls[0]?.[1].numbers).toEqual({ percentage: '15' });
  });

  it('#2080 TC4 shows a planned change with its date and takes another once it is cancelled', async () => {
    const { clear, user } = await openForm({
      numbers: { current: ownNumbers, planned: plannedNumbers },
    });
    expect(screen.getByText(/^New numbers apply from 0?4 Jan 2027\.$/)).toBeInTheDocument();
    expect(screen.getByText(/^Percentage: 20, Minimum: 5\./)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save numbers' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Cancel the change' }));

    expect(clear).toHaveBeenCalledExactlyOnceWith('standard_a', {
      commandId: expect.any(String),
      version: plannedNumbers.version,
      endsOn: plannedNumbers.validFrom,
    });
    expect(await screen.findByRole('button', { name: 'Save numbers' })).toBeInTheDocument();
  });

  it('#2080 TC4 does not cancel a planned change that has started since it was read', async () => {
    const { read, clear, user } = await openForm({ numbers: { planned: plannedNumbers } });
    read.mockResolvedValueOnce({ ...samplingNumbersSample, current: plannedNumbers });

    await user.click(screen.getByRole('button', { name: 'Cancel the change' }));

    expect(await screen.findByText(/^Somebody else changed these numbers\./)).toBeInTheDocument();
    expect(clear).not.toHaveBeenCalled();
  });

  it('#2080 TC5 goes back to the standard numbers with the version of its own', async () => {
    const { clear, user } = await openForm({ numbers: { current: ownNumbers } });

    await user.click(screen.getByRole('button', { name: 'Back to the standard numbers' }));

    expect(clear).toHaveBeenCalledExactlyOnceWith('standard_a', {
      commandId: expect.any(String),
      version: ownNumbers?.version,
    });
    expect(await screen.findByText('10 (standard value)')).toBeInTheDocument();
  });

  it('#2080 TC6 only shows the numbers, with the reason, to a person who may not change them', async () => {
    await openForm({ numbers: { current: ownNumbers }, canEdit: false });

    expect(screen.getByText('15 · Set for your company (standard value 10)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Change the numbers' })).toBeDisabled();
    expect(screen.getByText('You may read these numbers, not change them.')).toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });

  it.each([
    ['a moved version', refusal('WRITE-003')],
    [
      'a start that fits the numbers on screen',
      refusal('WRITE-001', [{ field: 'validFrom', message: 'Before the current value starts.' }]),
    ],
  ])('#2080 TC7 reads the numbers again and says so after %s', async (_cause, outcome) => {
    const { read, save, user } = await openForm();
    save.mockResolvedValueOnce(outcome);
    read.mockResolvedValue(samplingNumbersSample);

    await user.type(minimumField(), '6');
    await user.click(saveButton());

    expect(await screen.findByText(/^Somebody else changed these numbers\./)).toBeInTheDocument();
    expect(await screen.findByText('15 · Set for your company (standard value 10)')).toBeVisible();
    expect(percentageField()).toHaveValue('15');
  });

  it('#2080 TC8 leaves an empty number out, so that the standard value stands for it', async () => {
    const { save, user } = await openForm({
      numbers: {
        current: {
          validFrom: '2026-11-01',
          validTo: null,
          version: 2,
          numbers: { percentage: '15', minimum: 6 },
        },
      },
    });

    await user.clear(percentageField());
    await user.click(flagSwitch());
    await user.click(saveButton());

    expect(save.mock.calls[0]?.[1]).toMatchObject({ version: 2 });
    expect(save.mock.calls[0]?.[1].numbers).toEqual({ minimum: 6, flaggedUnitsJoin: false });
  });

  it.each(['0', '101', '12,5', 'abc'])(
    '#2080 TC9 names %s as no percentage at its field and sends nothing',
    async (typed) => {
      const { save, user } = await openForm();

      await user.type(percentageField(), typed);
      await user.click(saveButton());

      expect(percentageField()).toHaveAccessibleDescription(/Enter a percentage above 0/);
      expect(save).not.toHaveBeenCalled();
    },
  );

  it('#2080 TC9 names a maximum below the minimum at its field', async () => {
    const { save, user } = await openForm();

    await user.type(screen.getByRole('textbox', { name: /^Maximum/ }), '3');
    await user.keyboard('{Tab}');
    await user.click(saveButton());

    expect(screen.getByRole('textbox', { name: /^Maximum/ })).toHaveAccessibleDescription(
      /Enter no less than the minimum\./,
    );
    expect(save).not.toHaveBeenCalled();
  });

  it('#2080 TC3 shows a refused start date at the date', async () => {
    const { save, user } = await openForm();
    save.mockResolvedValueOnce(
      refusal('WRITE-001', [{ field: 'validFrom', message: 'The date cannot be in the past.' }]),
    );

    await user.type(percentageField(), '15');
    await chooseStart('2026-11-30');
    await user.click(saveButton());

    expect(await screen.findByText('The date cannot be in the past.')).toBeInTheDocument();
    expect(percentageField()).toHaveValue('15');
  });
});
