import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MemorySamplingNumbersApi,
  sampledStandardsSample,
  samplingNumbersSample,
  StandardsScreen,
  type SamplingNumbersApi,
} from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const api = { setup: () => Promise.resolve(sampledStandardsSample) };
const packNumbersOnly = new MemorySamplingNumbersApi({ ...samplingNumbersSample, current: null });

/** Opens the page and the standard, and gives the panel once its sampling part is there. */
async function openSampling(
  label = 'Standard A',
  samplingNumbers: SamplingNumbersApi = packNumbersOnly,
): Promise<HTMLElement> {
  render(
    <UiKitProvider timeZone="UTC">
      <StandardsScreen api={api} samplingNumbers={samplingNumbers} />
    </UiKitProvider>,
  );
  await userEvent.click(await screen.findByRole('button', { name: label }));
  const panel = screen.getByRole('region', { name: label });
  await within(panel).findByText('Sampling');
  return panel;
}

const factOf = (panel: HTMLElement, label: string) =>
  within(panel).getByText(label).parentElement?.querySelector('dd');

/** Serves the numbers of whichever standard the page asks for. */
const numbersOf = (standardCode: string) =>
  new MemorySamplingNumbersApi({ ...samplingNumbersSample, standardCode, current: null });

describe('sampling part of the standards screen', () => {
  it('#2079 TC1 says the sampling rule in words in the table and in the panel', async () => {
    const panel = await openSampling();

    const row = screen.getByRole('button', { name: 'Standard A' }).closest('tr');
    expect(row).toHaveTextContent('10 percent of units, minimum 4');
    expect(factOf(panel, 'Units to inspect')).toHaveTextContent('10 percent of units, minimum 4');
    expect(factOf(panel, 'Selection')).toHaveTextContent('Every nth unit');
    expect(factOf(panel, 'If any unit fails')).toHaveTextContent(
      'Raise to 30 percent and check again',
    );
  });

  it("#2079 TC2 shows the company's number in force with the standard value beside it", async () => {
    const panel = await openSampling(
      'Standard A',
      new MemorySamplingNumbersApi(samplingNumbersSample),
    );

    expect(factOf(panel, 'Units to inspect')).toHaveTextContent('15 percent of units, minimum 4');
    expect(factOf(panel, 'Percentage')).toHaveTextContent(
      '15 · Set for your company (standard value 10)',
    );
    expect(factOf(panel, 'Minimum')).toHaveTextContent('4 (standard value)');
  });

  it('#2079 TC3 lists the rows of a table plan with accept and reject for each class', async () => {
    const panel = await openSampling('Standard B', numbersOf('standard_b'));

    const table = within(panel).getByRole('table', { name: 'Table A' });
    const cells = within(table)
      .getAllByRole('row')
      .map((row) => [...row.children].map((cell) => cell.textContent));
    expect(cells).toEqual([
      ['Lot size', 'Sample size', 'Major: accept / reject', 'Minor: accept / reject'],
      ['2 to 50', '8', '0 / 1', '1 / 2'],
      ['51 and more', '20', '1 / 2', '2 / 3'],
    ]);
    expect(factOf(panel, 'Pieces to inspect')).toHaveTextContent('By lot size: Table A');
    expect(factOf(panel, 'Preview: a lot of 40 pieces')).toHaveTextContent(/^Inspect 8 pieces\.$/);
  });

  it('#2079 TC4 previews a lot of 40 units in counts', async () => {
    const panel = await openSampling();

    expect(factOf(panel, 'Preview: a lot of 40 units')).toHaveTextContent(
      'Inspect 4 units. If one fails: 12 units.',
    );
  });

  it('#2079 TC5 says that a standard without a plan leaves the choice to the inspector', async () => {
    const panel = await openSampling('Standard C');

    expect(panel).toHaveTextContent('No sampling: the inspector picks the units; at least 2');
    expect(within(panel).queryByText('Selection')).not.toBeInTheDocument();
  });

  it('#2079 TC6 shows whether flagged units join, with the source', async () => {
    const panel = await openSampling();
    expect(factOf(panel, 'Flagged units join the sample')).toHaveTextContent('On (standard value)');
    cleanup();

    const own = { numbers: { flaggedUnitsJoin: false }, version: 1 };
    const changed = await openSampling(
      'Standard A',
      new MemorySamplingNumbersApi({
        ...samplingNumbersSample,
        current: { validFrom: '2026-11-01', validTo: null, ...own },
      }),
    );
    expect(factOf(changed, 'Flagged units join the sample')).toHaveTextContent(
      'Off · Set for your company (standard value On)',
    );
  });

  it('#2079 TC7 keeps New standard off with its reason and offers no Hold lot', async () => {
    await openSampling();

    expect(screen.getByRole('button', { name: 'New standard' })).toBeDisabled();
    expect(screen.getByText('A new standard is not built yet.')).toBeInTheDocument();
    expect(screen.queryByText(/Hold lot/)).not.toBeInTheDocument();
  });

  it("#2079 TC4 previews nothing when the company's numbers no longer fit the plan", async () => {
    const current = {
      numbers: { maximum: 3 },
      validFrom: '2026-11-01',
      validTo: null,
      version: 1,
    };
    const panel = await openSampling(
      'Standard A',
      new MemorySamplingNumbersApi({ ...samplingNumbersSample, current }),
    );

    expect(panel).toHaveTextContent(
      'The numbers your company set no longer fit this standard. An inspection cannot start until they are changed.',
    );
    expect(within(panel).queryByText(/^Preview/)).not.toBeInTheDocument();
    expect(factOf(panel, 'Maximum')).toHaveTextContent('3 · Set for your company');
  });

  it("#2079 TC8 keeps the plan and says so when the company's numbers cannot be read", async () => {
    const samplingNumbers = new MemorySamplingNumbersApi(samplingNumbersSample);
    vi.spyOn(samplingNumbers, 'read').mockRejectedValue(new Error('The server is away.'));
    const panel = await openSampling('Standard A', samplingNumbers);

    expect(panel).toHaveTextContent(
      'The numbers your company set could not be loaded. These are the standard values.',
    );
    expect(factOf(panel, 'Units to inspect')).toHaveTextContent('10 percent of units, minimum 4');
  });
});
