import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  memoryStandardLimitsReads,
  standardLimitsSample,
  StandardsScreen,
  standardsSample,
  type StandardsScreenProps,
} from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const api = { setup: () => Promise.resolve(standardsSample) };

function renderStandards(props: Partial<StandardsScreenProps> = {}) {
  render(
    <UiKitProvider timeZone="UTC">
      <StandardsScreen api={api} {...props} />
    </UiKitProvider>,
  );
}

async function rowOf(label: string): Promise<HTMLElement> {
  const button = await screen.findByRole('button', { name: label });
  const row = button.closest('tr');
  if (!row) {
    throw new Error(`${label} is not in a table row.`);
  }
  return row;
}

describe('standards screen', () => {
  it('#1822 TC1 lists the standards with version, tests with units and pass rule in words', async () => {
    renderStandards();

    const first = await rowOf('Standard A');
    expect(first).toHaveTextContent('Width (MTR)');
    expect(first).toHaveTextContent('The lot passes when defects stay within the accept number.');
    expect(first).toHaveTextContent('v2');
    const second = await rowOf('Standard B');
    expect(second).toHaveTextContent('Length (MTR), Mass (KGM)');
    expect(second).toHaveTextContent('Each characteristic is judged against its limits.');
    expect(second).toHaveTextContent('v1');
  });

  it('#1822 TC1 narrows the table by the search, and Clear filters brings every standard back', async () => {
    renderStandards();
    await rowOf('Standard A');

    const search = screen.getByLabelText('Search standard, test');
    await userEvent.type(search, 'mass');
    expect(screen.queryByRole('button', { name: 'Standard A' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Standard B' })).toBeInTheDocument();

    await userEvent.type(search, ' of nothing');
    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(screen.getAllByRole('button', { name: /^Standard [AB]$/ })).toHaveLength(2);
  });

  it('#1822 TC2 shows the limits in force of a standard the host lists, with a link to change them', async () => {
    const onChangeLimits = vi.fn();
    renderStandards({
      limitsReads: memoryStandardLimitsReads([standardLimitsSample]),
      onChangeLimits,
    });

    const panel = await screen.findByRole('region', { name: 'Standard A' });
    expect(await within(panel).findByText('Limits in force')).toBeInTheDocument();
    expect(within(panel).getByText('Unit passes up to').parentElement).toHaveTextContent(
      '18.5 (yours; standard value 20)',
    );
    expect(within(panel).getByText('Lot average up to').parentElement).toHaveTextContent('16');
    await userEvent.click(within(panel).getByRole('button', { name: 'Change the limits' }));
    expect(onChangeLimits).toHaveBeenCalledOnce();
  });

  it('#1822 TC2 shows no limits for a standard the host does not list, whatever its method', async () => {
    renderStandards({
      limitsReads: memoryStandardLimitsReads([standardLimitsSample]),
      onChangeLimits: vi.fn(),
    });
    await screen.findByText('Limits in force');

    await userEvent.click(screen.getByRole('button', { name: 'Standard B' }));

    expect(screen.getByRole('heading', { name: 'Standard B' })).toHaveFocus();
    expect(screen.queryByText('Limits in force')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change the limits' })).not.toBeInTheDocument();
  });

  it('#1822 TC2 says the limits could not be loaded, and keeps the standard', async () => {
    renderStandards({
      limitsReads: {
        ...memoryStandardLimitsReads([standardLimitsSample]),
        read: () => Promise.reject(new Error('The limits failed.')),
      },
    });

    expect(await screen.findByText('The limits could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Standard A' })).toBeInTheDocument();
  });

  it('#1822 TC3 says what is not there yet: New standard, Save draft and Publish are turned off', async () => {
    renderStandards();
    await rowOf('Standard A');

    for (const [name, reason] of [
      ['New standard', 'A new standard is not built yet.'],
      ['Save draft', 'Saving a draft is not built yet.'],
      ['Publish', 'Publishing a standard is not built yet.'],
    ] as const) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
      expect(screen.getByText(reason)).toBeInTheDocument();
    }
  });
});
