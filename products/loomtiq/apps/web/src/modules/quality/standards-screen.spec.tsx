import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import {
  characteristicLimitsSample,
  MemoryInspectionApi,
  StandardsScreen,
} from '@loomtiq/quality/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

function renderStandards(
  api = new MemoryInspectionApi(),
  limitsChangePath = '/quality/point-limits',
) {
  return render(
    <UiKitProvider timeZone="UTC">
      <StandardsScreen api={api} limitsChangePath={limitsChangePath} />
    </UiKitProvider>,
  );
}

describe('standards screen', () => {
  it('#1822 TC1 lists the standards with version, tests and scoring method', async () => {
    renderStandards();

    expect(await screen.findByRole('heading', { name: 'Standards' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Standard A' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Standard B' })).toBeInTheDocument();
    expect(screen.getAllByText('Version 1')).toHaveLength(2);
    expect(screen.getAllByText('Width (MTR)')).toHaveLength(2);
    expect(screen.getAllByText('The score counts the defects found.')).toHaveLength(2);
  });

  it('#1822 TC2 shows the limits in force and a link to change them', async () => {
    renderStandards(new MemoryInspectionApi(characteristicLimitsSample));
    await screen.findByRole('heading', { name: 'Standard A' });
    await userEvent.click(screen.getByRole('button', { name: 'Select Standard A' }));

    expect(await screen.findByText('Limits in force')).toBeInTheDocument();
    expect(screen.getByText(/Length: In use now 18/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Change the limits' })).toHaveAttribute(
      'href',
      '/quality/point-limits',
    );
  });

  it('#1822 TC3 says what is not there yet: New standard, Save draft and Publish are turned off', async () => {
    renderStandards();
    await screen.findByRole('heading', { name: 'Standards' });

    expect(screen.getByText('A new standard is not built yet.')).toBeInTheDocument();
    expect(screen.getByText('Saving a draft is not built yet.')).toBeInTheDocument();
    expect(screen.getByText('Publishing a standard is not built yet.')).toBeInTheDocument();
    expect(screen.queryByText('Sampling')).not.toBeInTheDocument();
  });
});
