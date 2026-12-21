import { cleanup, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { MemoryInventoryReadApi } from '@loomtiq/inventory/ui';
import { putAwayTable, renderScreen } from './put-away-screen-fixtures';

afterEach(cleanup);

async function renderedScreen(canSave = true) {
  const view = renderScreen(new MemoryInventoryReadApi(), {}, canSave);
  await putAwayTable();
  return view;
}

describe('put-away screen frame', () => {
  it('#719 TC1 the header has the title, the honest subtitle and a turned-off store select', async () => {
    await renderedScreen();

    expect(screen.getByRole('heading', { level: 1, name: 'Putaway' })).toBeInTheDocument();
    expect(
      screen.getByText(/^Pallets and loose stock that arrived and wait for a storage place/),
    ).toBeInTheDocument();
    const store = screen.getByRole('combobox', { name: 'Store' });
    expect(store).toBeDisabled();
    expect(store).toHaveAccessibleDescription('Stores are not set up yet');
    expect(screen.getByText('All stores')).toBeInTheDocument();
  });

  it('#719 TC2 the forklift button is turned off and names its reason', async () => {
    await renderedScreen();

    const button = screen.getByRole('button', { name: 'Assign selected to forklift' });

    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription('Forklift tasks are not set up yet');
    expect(screen.getByText('Forklift tasks are not set up yet')).toBeVisible();
  });

  it('#719 TC3 the Rack card shows its hint, all five legend entries and an empty grid', async () => {
    await renderedScreen();

    const rack = screen.getByRole('region', { name: 'Rack' });

    expect(within(rack).getByText('Choose a place with Change to see its rack')).toBeVisible();
    for (const entry of ['Empty', 'Partly used', 'Full', 'Chosen', 'Locked for count']) {
      expect(within(rack).getByText(entry)).toBeVisible();
    }
    expect(within(rack).queryByRole('list', { name: 'Places in the rack' })).toBeNull();
  });

  it('#719 TC4 the forklift queue says nothing is there yet and handheld put-away is not built', async () => {
    await renderedScreen();

    const queue = screen.getByRole('region', { name: 'Forklift queue' });

    expect(within(queue).getByText('No forklift tasks yet.')).toBeVisible();
    expect(
      within(screen.getByRole('region', { name: 'Rack' })).getByText(
        'Handheld put-away is not built yet',
      ),
    ).toBeVisible();
  });

  it('#719 TC5 the footnote under the table says suggestion rules are not set up', async () => {
    await renderedScreen();

    expect(
      screen.getByText('Suggestion rules are not set up yet. Use Change to choose a place.'),
    ).toBeVisible();
  });

  it('#719 TC8 without the save right the frame still shows and the actions stay off', async () => {
    await renderedScreen(false);

    expect(screen.getByRole('heading', { level: 1, name: 'Putaway' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assign selected to forklift' })).toBeDisabled();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Put away selected/ })).toBeNull();
  });

  it('#719 the frame has no axe violations', async () => {
    const { container } = await renderedScreen();

    const results = await axe.run(container, { resultTypes: ['violations'] });

    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
