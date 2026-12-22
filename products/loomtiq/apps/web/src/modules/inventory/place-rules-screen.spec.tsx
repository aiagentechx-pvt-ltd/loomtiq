import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import {
  MemoryPlaceRuleApi,
  PlaceRulesScreen,
  placeRuleSampleRows,
  placeRuleSampleUse,
  placeRuleSampleZones,
  type PlaceRuleApi,
} from '@loomtiq/inventory/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const [roomyPlace, crowdedPlace] = placeRuleSampleRows;
const otherPersonCommandId = '0199b2a0-7c31-7abc-8def-010000000001';

function renderScreen(api: PlaceRuleApi, canSave = true) {
  return render(
    <UiKitProvider>
      <PlaceRulesScreen
        api={api}
        canSave={canSave}
        zones={placeRuleSampleZones}
        usedByPlace={placeRuleSampleUse}
      />
    </UiKitProvider>,
  );
}

async function ruleRow(text: string) {
  const table = await screen.findByRole('table', { name: 'Place rules' });
  const row = within(table)
    .getAllByRole('row')
    .find((candidate) => candidate.textContent?.includes(text));
  if (!row) {
    throw new Error(`No rule row holds ${text}.`);
  }
  return row;
}

async function openEditor(code: string) {
  await userEvent.click(await screen.findByRole('button', { name: `Edit ${code}` }));
  return screen.findByRole('dialog');
}

describe('Zones and capacity screen', () => {
  it('#933 TC1 each place shows its zone, capacity, use and over capacity in words', async () => {
    renderScreen(new MemoryPlaceRuleApi());

    const roomy = await ruleRow('STO-A1');
    expect(within(roomy).getByText('Zone A')).toBeInTheDocument();
    expect(within(roomy).getByText('10 units')).toBeInTheDocument();
    expect(within(roomy).getByText(/6 units/)).toBeInTheDocument();
    expect(within(roomy).getByText('Within capacity')).toBeInTheDocument();
    expect(within(roomy).queryByText('Over capacity')).toBeNull();

    const crowded = await ruleRow('STO-A2');
    expect(within(crowded).getByText('Zone B')).toBeInTheDocument();
    expect(within(crowded).getByText('4 units')).toBeInTheDocument();
    expect(within(crowded).getByText(/7 units/)).toBeInTheDocument();
    expect(within(crowded).getByText('Over capacity')).toBeInTheDocument();
  });

  it('#933 TC2 a place with no zone shows that it takes any status', async () => {
    renderScreen(new MemoryPlaceRuleApi());

    const open = await ruleRow('STO-A3');
    expect(within(open).getByText('No zone: takes any status')).toBeInTheDocument();
    expect(within(open).getByText('No limit')).toBeInTheDocument();
    expect(within(open).queryByText('Over capacity')).toBeNull();
  });

  it('#933 TC2 the zone filter narrows the list to the places with no zone', async () => {
    renderScreen(new MemoryPlaceRuleApi());
    await ruleRow('STO-A1');

    await userEvent.click(screen.getByRole('combobox', { name: 'Zone' }));
    await userEvent.click(await screen.findByTitle('No zone: takes any status'));

    expect(await ruleRow('STO-A3')).toBeInTheDocument();
    expect(screen.queryByText(/STO-A1/)).toBeNull();
    expect(screen.queryByText(/STO-A2/)).toBeNull();
  });

  it('#933 TC3 an edit on a stale version shows the refusal and offers a reload', async () => {
    const api = new MemoryPlaceRuleApi();
    renderScreen(api);
    const dialog = await openEditor('STO-A1');

    // Another person saves this place while the dialog is open.
    await api.save({
      commandId: otherPersonCommandId,
      locationId: roomyPlace?.locationId ?? '',
      expectedVersion: roomyPlace?.version ?? null,
      zoneKey: 'zone_b',
      capacityUnits: 8,
    });
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('Your save was not applied.');
    expect(alert).toHaveTextContent('Someone else changed this place.');
    expect(within(dialog).getByRole('button', { name: /Save rule/ })).toBeDisabled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Reload rules' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    const reloaded = await ruleRow('STO-A1');
    expect(within(reloaded).getByText('8 units')).toBeInTheDocument();
    expect(within(reloaded).getByText('Zone B')).toBeInTheDocument();
  });

  it('#933 a saved rule shows in the list on the next read', async () => {
    renderScreen(new MemoryPlaceRuleApi());
    const dialog = await openEditor('STO-A3');

    const capacity = within(dialog).getByRole('spinbutton', { name: /Capacity/ });
    await userEvent.type(capacity, '12');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    const saved = await ruleRow('STO-A3');
    expect(within(saved).getByText('12 units')).toBeInTheDocument();
    expect(within(saved).getByText('Within capacity')).toBeInTheDocument();
  });

  it('#933 without permission to save the table has no Edit buttons', async () => {
    renderScreen(new MemoryPlaceRuleApi(), false);
    await ruleRow('STO-A1');
    expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
  });

  it('#933 TC4 every control is reached with the keyboard alone', async () => {
    renderScreen(new MemoryPlaceRuleApi());
    await ruleRow('STO-A1');

    await userEvent.tab();
    expect(screen.getByRole('combobox', { name: 'Zone' })).toHaveFocus();
    // The scroll region of a wide table takes the focus next, so it can be scrolled.
    await userEvent.tab();
    expect(screen.getByRole('region', { name: 'Zones and capacity' })).toHaveFocus();
    for (const rule of placeRuleSampleRows) {
      await userEvent.tab();
      expect(screen.getByRole('button', { name: `Edit ${rule.code}` })).toHaveFocus();
    }

    screen.getByRole('button', { name: `Edit ${crowdedPlace?.code ?? ''}` }).focus();
    await userEvent.keyboard('{Enter}');
    const dialog = await screen.findByRole('dialog');
    const reached = new Set<Element | null>();
    for (let step = 0; step < 8; step += 1) {
      await userEvent.tab();
      reached.add(document.activeElement);
    }
    const controls = [
      within(dialog).getByRole('combobox', { name: 'Zone' }),
      within(dialog).getByRole('spinbutton', { name: /Capacity/ }),
      within(dialog).getByRole('button', { name: 'Cancel' }),
      within(dialog).getByRole('button', { name: 'Save rule' }),
    ];
    for (const control of controls) {
      expect(reached.has(control)).toBe(true);
    }
  });

  it('#933 TC4 the table and the open dialog have no axe violations', async () => {
    renderScreen(new MemoryPlaceRuleApi());
    await ruleRow('STO-A1');
    const onTable = await axe.run(screen.getByRole('region', { name: 'Zones and capacity' }), {
      resultTypes: ['violations'],
    });
    expect(onTable.violations.map((violation) => violation.id)).toEqual([]);

    const dialog = await openEditor('STO-A1');
    const onDialog = await axe.run(dialog, { resultTypes: ['violations'] });
    expect(onDialog.violations.map((violation) => violation.id)).toEqual([]);
  });
});
