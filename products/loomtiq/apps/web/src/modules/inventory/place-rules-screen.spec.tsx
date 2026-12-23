import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  MemoryPlaceRuleApi,
  PlaceRulesScreen,
  placeRuleSamplePlacesWithoutRule,
  placeRuleSamplePlaceWithoutZone,
  placeRuleSampleReads,
  placeRuleSampleRows,
  placeRuleSampleUse,
  placeRuleSampleZones,
  type PlaceReads,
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

async function showPlacesWithoutZone() {
  await userEvent.click(await screen.findByRole('combobox', { name: 'Zone' }));
  await userEvent.click(await screen.findByTitle('No zone: takes any status'));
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

  it('#933 TC22 the no-zone filter lists the places with no zone, also those with no rule', async () => {
    renderScreen(new MemoryPlaceRuleApi());
    await ruleRow('STO-A1');

    await showPlacesWithoutZone();

    expect(await ruleRow('STO-B1')).toHaveTextContent('No zone: takes any status');
    expect(await ruleRow('STO-A3')).toBeInTheDocument();
    expect(screen.queryByText(/STO-A1/)).toBeNull();
    expect(screen.queryByText(/STO-A2/)).toBeNull();
  });

  it('#933 TC29 a zone in the filter lists the places with that zone only', async () => {
    renderScreen(new MemoryPlaceRuleApi());
    await ruleRow('STO-A1');

    await userEvent.click(screen.getByRole('combobox', { name: 'Zone' }));
    await userEvent.click(await screen.findByTitle('Zone B'));

    expect(await ruleRow('STO-A2')).toBeInTheDocument();
    expect(screen.queryByText(/STO-A1/)).toBeNull();
    expect(screen.queryByText(/STO-A3/)).toBeNull();
  });

  it('#933 TC29 a zone no place has says so, and Clear filters shows every rule', async () => {
    renderScreen(new MemoryPlaceRuleApi(placeRuleSampleRows.slice(0, 1)));
    await ruleRow('STO-A1');
    await userEvent.click(screen.getByRole('combobox', { name: 'Zone' }));
    await userEvent.click(await screen.findByTitle('Zone B'));
    expect(await screen.findByText('No place is in this zone.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Clear filters' }));

    expect(await ruleRow('STO-A1')).toBeInTheDocument();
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

const pickerName = 'Set the zone of a place';
const [binUnderA1, freePlace] = placeRuleSamplePlacesWithoutRule;

interface PickerOptions extends Partial<PlaceReads> {
  canSave?: boolean;
}

function renderWithPicker(api: PlaceRuleApi, { canSave = true, ...reads }: PickerOptions = {}) {
  return render(
    <UiKitProvider>
      <PlaceRulesScreen
        api={api}
        canSave={canSave}
        zones={placeRuleSampleZones}
        placeReads={{ ...placeRuleSampleReads, ...reads }}
      />
    </UiKitProvider>,
  );
}

async function pickPlace(path: string) {
  await userEvent.click(await screen.findByRole('combobox', { name: pickerName }));
  await userEvent.click(await screen.findByTitle(path));
  return screen.findByRole('dialog');
}

describe('Zones and capacity screen: a place with no rule yet', () => {
  it('#933 TC6 a place with no rule is given a zone, and shows in the list', async () => {
    const api = new MemoryPlaceRuleApi();
    const save = vi.spyOn(api, 'save');
    renderWithPicker(api);

    const dialog = await pickPlace('STO/B1');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Zone' }));
    await userEvent.click(await screen.findByTitle('Zone B'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));

    const saved = await ruleRow('STO-B1');
    expect(within(saved).getByText('Zone B')).toBeInTheDocument();
    expect(save.mock.lastCall?.[0]).toMatchObject({
      locationId: freePlace?.locationId,
      expectedVersion: null,
      zoneKey: 'zone_b',
      capacityUnits: null,
    });
  });

  it('#933 TC7 a place under one with a rule starts from the zone it takes from it', async () => {
    const api = new MemoryPlaceRuleApi();
    const save = vi.spyOn(api, 'save');
    renderWithPicker(api);

    const dialog = await pickPlace('STO/A1/01');
    expect(within(dialog).getByText(/has no rule of its own yet/)).toBeInTheDocument();
    const capacity = within(dialog).getByRole('spinbutton', { name: /Capacity/ });
    await userEvent.clear(capacity);
    await userEvent.type(capacity, '2');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));

    await ruleRow('STO-A1-01');
    expect(save.mock.lastCall?.[0]).toMatchObject({
      locationId: binUnderA1?.locationId,
      expectedVersion: null,
      zoneKey: 'zone_a',
      capacityUnits: 2,
    });
  });

  it('#933 TC8 a place that has a rule opens on that rule', async () => {
    const api = new MemoryPlaceRuleApi();
    const save = vi.spyOn(api, 'save');
    renderWithPicker(api);

    const dialog = await pickPlace('STO/A2');
    expect(within(dialog).queryByText(/has no rule of its own yet/)).toBeNull();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));

    await waitFor(() => {
      expect(save.mock.lastCall?.[0]).toMatchObject({ expectedVersion: 2, zoneKey: 'zone_b' });
    });
  });

  it('#933 TC9 the picker waits until the rules are read', async () => {
    const api = new MemoryPlaceRuleApi();
    vi.spyOn(api, 'list').mockRejectedValueOnce(new Error('offline'));
    renderWithPicker(api);
    const retry = await screen.findByRole('button', { name: 'Try again' });
    expect(screen.queryByRole('combobox', { name: pickerName })).toBeNull();
    await userEvent.click(retry);
    expect(await screen.findByRole('combobox', { name: pickerName })).toBeInTheDocument();
  });

  it('#933 TC9 there is no picker without the right to save', async () => {
    renderWithPicker(new MemoryPlaceRuleApi(), { canSave: false });
    await ruleRow('STO-A1');
    expect(screen.queryByRole('combobox', { name: pickerName })).toBeNull();
  });

  it('#933 TC10 a failed place search says so and Try again reads the places', async () => {
    const findPlaces = vi
      .fn<PlaceReads['findPlaces']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(placeRuleSampleReads.findPlaces);
    renderWithPicker(new MemoryPlaceRuleApi(), { findPlaces });

    expect(await screen.findByText('Places could not be loaded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => {
      expect(screen.queryByText('Places could not be loaded.')).toBeNull();
    });
    expect(await pickPlace('STO/B1')).toBeInTheDocument();
  });

  it('#933 TC12 the starting zone is the one the server gives, not a listed rule with the same path', async () => {
    const [ruleOfA1] = placeRuleSampleRows;
    if (ruleOfA1 === undefined) {
      throw new Error('The sample has no rule for STO-A1.');
    }
    // Another branch the person sees has the same rack, in another zone.
    renderWithPicker(new MemoryPlaceRuleApi([{ ...ruleOfA1, zoneKey: 'zone_b' }]));

    const dialog = await pickPlace('STO/A1/01');

    expect(within(dialog).getByTitle('Zone A')).toBeInTheDocument();
    expect(within(dialog).queryByTitle('Zone B')).toBeNull();
  });

  it('#933 TC13 the dialog stays closed when what applies to the place cannot be read', async () => {
    const readRack = vi
      .fn<PlaceReads['readRack']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(placeRuleSampleReads.readRack);
    renderWithPicker(new MemoryPlaceRuleApi(), { readRack });
    await userEvent.click(await screen.findByRole('combobox', { name: pickerName }));
    await userEvent.click(await screen.findByTitle('STO/A1/01'));

    expect(
      await screen.findByText('What applies to STO/A1/01 now could not be loaded.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('#933 TC14 a slow read does not replace the place opened meanwhile', async () => {
    let answerRead: () => void = () => undefined;
    const readRack: PlaceReads['readRack'] = (locationId) =>
      new Promise((resolve) => {
        answerRead = () => {
          resolve(placeRuleSampleReads.readRack(locationId));
        };
      });
    renderWithPicker(new MemoryPlaceRuleApi(), { readRack });
    await userEvent.click(await screen.findByRole('combobox', { name: pickerName }));
    await userEvent.click(await screen.findByTitle('STO/A1/01'));
    const dialog = await openEditor('STO-A2');

    await act(async () => {
      answerRead();
      await Promise.resolve();
    });

    expect(within(dialog).getByText('Zone and capacity of STO-A2')).toBeInTheDocument();
    expect(within(dialog).getByTitle('Zone B')).toBeInTheDocument();
  });

  it('#933 TC15 of two places picked in a row, only the last one opens', async () => {
    const answers: (() => Promise<void>)[] = [];
    const readRack: PlaceReads['readRack'] = (locationId) =>
      new Promise((resolve) => {
        answers.push(() =>
          act(async () => {
            resolve(placeRuleSampleReads.readRack(locationId));
            await Promise.resolve();
          }),
        );
      });
    renderWithPicker(new MemoryPlaceRuleApi(), { readRack });
    for (const path of ['STO/A1/01', 'STO/B1']) {
      await userEvent.click(await screen.findByRole('combobox', { name: pickerName }));
      await userEvent.click(await screen.findByTitle(path));
    }

    await answers[0]?.();
    expect(screen.queryByRole('dialog')).toBeNull();
    await answers[1]?.();

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Zone and capacity of STO/B1')).toBeInTheDocument();
  });

  it('#933 TC4 the place picker is reached with the keyboard and has no axe violations', async () => {
    renderWithPicker(new MemoryPlaceRuleApi());
    await ruleRow('STO-A1');

    await userEvent.tab();
    expect(screen.getByRole('combobox', { name: 'Zone' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('combobox', { name: pickerName })).toHaveFocus();
    const result = await axe.run(document.body, {
      resultTypes: ['violations'],
      rules: { region: { enabled: false } },
    });
    expect(result.violations.map((violation) => violation.id)).toEqual([]);
  });
});

describe('Zones and capacity screen: the places with no zone', () => {
  it('#933 TC23 a place given a zone from the list leaves it', async () => {
    const api = new MemoryPlaceRuleApi();
    const save = vi.spyOn(api, 'save');
    renderScreen(api);
    await showPlacesWithoutZone();

    const dialog = await openEditor('STO-B1');
    await userEvent.click(within(dialog).getByRole('combobox', { name: 'Zone' }));
    // The toolbar's filter keeps its own closed list on the page; the dialog's opened last.
    const zoneChoice = (await screen.findAllByTitle('Zone B')).at(-1);
    if (zoneChoice === undefined) {
      throw new Error('The dialog offers no Zone B.');
    }
    await userEvent.click(zoneChoice);
    await userEvent.click(within(dialog).getByRole('button', { name: 'Save rule' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(await ruleRow('STO-A3')).toBeInTheDocument();
    expect(screen.queryByText(/STO-B1/)).toBeNull();
    expect(save.mock.lastCall?.[0]).toMatchObject({ expectedVersion: null, zoneKey: 'zone_b' });
  });

  it('#933 TC24 a first rule starts from the capacity the place takes from above', async () => {
    const api = new MemoryPlaceRuleApi();
    vi.spyOn(api, 'withoutZone').mockResolvedValue({
      rows: [{ ...placeRuleSamplePlaceWithoutZone, capacityUnits: 6 }],
      nextPageToken: null,
    });
    renderScreen(api);
    await showPlacesWithoutZone();

    const dialog = await openEditor('STO-B1');

    expect(within(dialog).getByRole('spinbutton', { name: /Capacity/ })).toHaveValue('6');
    expect(within(dialog).getByText(/has no rule of its own yet/)).toBeInTheDocument();
  });

  it('#933 TC25 Load more adds the next page', async () => {
    const api = new MemoryPlaceRuleApi();
    const withoutZone = vi
      .spyOn(api, 'withoutZone')
      .mockResolvedValueOnce({ rows: [placeRuleSamplePlaceWithoutZone], nextPageToken: 'page-2' })
      .mockResolvedValueOnce({
        rows: [
          {
            ...placeRuleSamplePlaceWithoutZone,
            locationId: '0199b2a0-7c31-7abc-8def-050000000006',
            code: 'STO-B2',
          },
        ],
        nextPageToken: null,
      });
    renderScreen(api);
    await showPlacesWithoutZone();

    await userEvent.click(await screen.findByRole('button', { name: 'Load more' }));

    expect(await ruleRow('STO-B2')).toBeInTheDocument();
    expect(await ruleRow('STO-B1')).toBeInTheDocument();
    expect(withoutZone).toHaveBeenLastCalledWith(expect.objectContaining({ pageToken: 'page-2' }));
    expect(screen.queryByRole('button', { name: 'Load more' })).toBeNull();
  });

  it('#933 TC26 a failed read says so and Try again reads the places', async () => {
    const api = new MemoryPlaceRuleApi();
    vi.spyOn(api, 'withoutZone').mockRejectedValueOnce(new Error('offline'));
    renderScreen(api);
    await showPlacesWithoutZone();

    expect(
      await screen.findByText('The places with no zone could not be loaded.'),
    ).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await ruleRow('STO-B1')).toBeInTheDocument();
  });

  it('#933 TC26 the list shows even when the rules could not be read', async () => {
    const api = new MemoryPlaceRuleApi();
    vi.spyOn(api, 'list').mockRejectedValue(new Error('offline'));
    renderScreen(api);
    await screen.findByText('The place rules could not be loaded.');
    await showPlacesWithoutZone();

    expect(await ruleRow('STO-B1')).toBeInTheDocument();
  });

  it('#933 TC27 says so when no place is without a zone', async () => {
    const api = new MemoryPlaceRuleApi();
    vi.spyOn(api, 'withoutZone').mockResolvedValue({ rows: [], nextPageToken: null });
    renderScreen(api);
    await showPlacesWithoutZone();

    expect(await screen.findByText('No place is without a zone.')).toBeInTheDocument();
  });

  it('#933 TC28 a person who may not save sees the places without Edit', async () => {
    renderScreen(new MemoryPlaceRuleApi(), false);
    await showPlacesWithoutZone();
    await ruleRow('STO-B1');

    expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
  });

  it('#933 TC28 the list has no axe violations', async () => {
    renderScreen(new MemoryPlaceRuleApi());
    await showPlacesWithoutZone();
    await ruleRow('STO-B1');

    const result = await axe.run(screen.getByRole('region', { name: 'Zones and capacity' }), {
      resultTypes: ['violations'],
    });
    expect(result.violations.map((violation) => violation.id)).toEqual([]);
  });
});
