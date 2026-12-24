import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { integrationSetupErrors } from '@loomtiq/contracts';
import {
  integrationSampleIds,
  MappingScreen,
  MemoryIntegrationApi,
  type MappingScreenProps,
} from '@loomtiq/integration/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const connectionId = integrationSampleIds.healthyConnection;
const units = [
  { value: 'KGM', label: 'Kilogram' },
  { value: 'MTR', label: 'Metre' },
  { value: 'H87', label: 'Piece' },
  { value: 'LTR', label: 'Litre' },
];

function renderMapping(props: Partial<MappingScreenProps> = {}) {
  const api = new MemoryIntegrationApi({ withSampleConnections: true });
  const shown = { api, connectionId, units, canSave: true, ...props };
  const view = render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <MappingScreen {...shown} />
    </UiKitProvider>,
  );
  return { ...view, api: shown.api };
}

const codeOfRow = (row: number) =>
  screen.getByRole('textbox', { name: `Code in the connected system, row ${row}` });
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

async function savedPage() {
  await screen.findByRole('heading', { name: 'Unit mapping: First system' });
}

async function choose(label: string, row: number, option: string) {
  await userEvent.click(screen.getByRole('combobox', { name: `${label}, row ${row}` }));
  // A unit chosen in the table has the same title; the open list comes after the page.
  const inList = (await screen.findAllByTitle(option)).at(-1);
  if (!inList) {
    throw new Error(`The list of ${label} has no option ${option}.`);
  }
  await userEvent.click(inList);
}

async function checkQuantity(text: string) {
  const quantity = screen.getByRole('textbox', { name: 'Quantity' });
  await userEvent.clear(quantity);
  await userEvent.type(quantity, text);
}

const checkCard = () => screen.getByRole('region', { name: 'Check a mapping' });

describe('unit mapping', () => {
  it('#504 TC1 shows the rows, the version and who saved it', async () => {
    renderMapping();
    await savedPage();

    expect(
      screen.getByText('Version 2 · saved by Sample person, 20 Nov 2026, 09:30'),
    ).toBeInTheDocument();
    expect([1, 2, 3].map((row) => codeOfRow(row))).toEqual([
      expect.objectContaining({ value: 'KG' }),
      expect.objectContaining({ value: 'M' }),
      expect.objectContaining({ value: 'PCS' }),
    ]);
    expect(within(screen.getByRole('table')).getByText('Kilogram')).toBeInTheDocument();
  });

  it('#504 TC2 saves every row as the version after the one read', async () => {
    const { api } = renderMapping();
    const save = vi.spyOn(api, 'saveUnitMappings');
    await savedPage();

    await userEvent.clear(codeOfRow(1));
    await userEvent.type(codeOfRow(1), 'KILO');
    await press('+ Add unit');
    await choose('Loomtiq unit', 4, 'Litre');
    await userEvent.type(codeOfRow(4), 'L');
    await choose('Decimals', 4, '3');
    await press('Save changes');

    expect(await screen.findByText(/^Version 3 · saved by Sample person/)).toBeInTheDocument();
    expect(save.mock.calls[0]?.[0]).toMatchObject({
      connectionId,
      basedOnVersion: 2,
      rows: [
        { unit: 'KGM', externalUnitCode: 'KILO', decimals: 2 },
        { unit: 'MTR', externalUnitCode: 'M', decimals: 2 },
        { unit: 'H87', externalUnitCode: 'PCS', decimals: 0 },
        { unit: 'LTR', externalUnitCode: 'L', decimals: 3 },
      ],
    });
  });

  it('#504 TC2 the first set of a connection is based on version 0', async () => {
    const { api } = renderMapping({ connectionId: integrationSampleIds.failingConnection });
    const save = vi.spyOn(api, 'saveUnitMappings');
    expect(await screen.findByText('No unit is mapped yet.')).toBeInTheDocument();

    await press('+ Add unit');
    await choose('Loomtiq unit', 1, 'Metre');
    await userEvent.type(codeOfRow(1), 'M');
    await choose('Decimals', 1, '2');
    await press('Save changes');

    await screen.findByText(/^Version 1 · saved by/);
    expect(save.mock.calls[0]?.[0].basedOnVersion).toBe(0);
  });

  it('#504 TC2 an empty first set cannot be saved', async () => {
    renderMapping({ connectionId: integrationSampleIds.failingConnection });
    await screen.findByText('No unit is mapped yet.');

    expect(screen.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  });

  it('#504 TC4 removing the only row also removes its correction', async () => {
    renderMapping({ connectionId: integrationSampleIds.failingConnection });
    await screen.findByText('No unit is mapped yet.');
    await press('+ Add unit');
    await press('Save changes');
    expect(screen.getByText('Some fields need a correction.')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: /^Remove/ }));

    expect(screen.queryByText('Some fields need a correction.')).not.toBeInTheDocument();
  });

  it('#504 TC2 a set saved by someone else meanwhile is not replaced, and Reload shows it', async () => {
    const { api } = renderMapping();
    await savedPage();
    await userEvent.type(codeOfRow(1), 'X');
    await api.saveUnitMappings({
      commandId: '0199b2a0-7c31-7abc-8def-000000000099',
      connectionId,
      basedOnVersion: 2,
      rows: [{ unit: 'KGM', externalUnitCode: 'KGS', decimals: 1 }],
    });

    await press('Save changes');
    expect(
      await screen.findByText(integrationSetupErrors.unitMappingsChanged.message),
    ).toBeInTheDocument();
    await press('Reload');

    await savedPage();
    expect(codeOfRow(1)).toHaveValue('KGS');
  });

  it('#504 TC2 a lost answer keeps the rows and sends the same command again', async () => {
    const { api } = renderMapping();
    const save = vi.spyOn(api, 'saveUnitMappings').mockRejectedValueOnce(new Error('No answer'));
    await savedPage();

    await userEvent.type(codeOfRow(1), 'X');
    await press('Save changes');
    await screen.findByRole('alert');
    expect(codeOfRow(1)).toHaveValue('KGX');
    expect(codeOfRow(1)).toBeDisabled();
    await press('Send it again');

    await screen.findByText(/^Version 3/);
    expect(save.mock.calls[1]?.[0]).toEqual(save.mock.calls[0]?.[0]);
  });

  it('#504 TC2 a refused unit keeps its message when another row is removed', async () => {
    const { api } = renderMapping();
    const { code, message } = integrationSetupErrors.unitUnknown;
    vi.spyOn(api, 'saveUnitMappings').mockResolvedValue({
      ok: false,
      failure: { code, message, fields: [{ field: 'rows.1.unit', message }] },
    });
    await savedPage();
    const unitOfRow = (row: number) =>
      screen.getByRole('combobox', { name: `Loomtiq unit, row ${row}` });

    await press('Save changes');
    await waitFor(() => expect(unitOfRow(2)).toHaveAccessibleDescription(message));
    const [removeFirst] = screen.getAllByRole('button', { name: /^Remove/ });
    if (!removeFirst) {
      throw new Error('The table has no Remove button.');
    }
    await userEvent.click(removeFirst);

    expect(unitOfRow(1)).toHaveAccessibleDescription(message);
    expect(screen.getByRole('button', { name: '+ Add unit' })).toHaveFocus();
  });

  it('#504 TC3 a quantity with more decimals than the mapping does not fit, and nothing is rounded', async () => {
    renderMapping();
    await savedPage();

    await checkQuantity('12.345');
    expect(checkCard()).toHaveTextContent(
      /12\.345 .+ does not fit: the connected system keeps 2 decimals for this unit\./,
    );

    await checkQuantity('12.34');
    expect(checkCard()).toHaveTextContent(/12\.34 .+ fits\./);
  });

  it('#504 TC3 zeros at the end do not count as decimals', async () => {
    renderMapping();
    await savedPage();

    await checkQuantity('12.340');

    expect(checkCard()).toHaveTextContent(/fits\./);
  });

  it.each(['12.', '12,5', '-1', '007', '123456789012345', `0.${'1'.repeat(101)}`])(
    '#504 TC3 gives no verdict on %s',
    async (text) => {
      renderMapping();
      await savedPage();

      await checkQuantity(text);

      expect(screen.getByRole('textbox', { name: 'Quantity' })).toHaveAccessibleDescription(
        'Enter a quantity such as 12.5.',
      );
      expect(within(checkCard()).getByRole('status')).toBeEmptyDOMElement();
    },
  );

  it('#504 TC4 marks both rows of a repeated unit and sends nothing', async () => {
    const { api } = renderMapping();
    const save = vi.spyOn(api, 'saveUnitMappings');
    await savedPage();

    await choose('Loomtiq unit', 2, 'Kilogram');
    await press('Save changes');

    expect(screen.getAllByText('This unit is mapped twice.')).toHaveLength(2);
    expect(save).not.toHaveBeenCalled();
  });

  it('#504 TC4 an empty row is not sent, and its decimals are not taken as 0', async () => {
    const { api } = renderMapping();
    const save = vi.spyOn(api, 'saveUnitMappings');
    await savedPage();

    await press('+ Add unit');
    await press('Save changes');

    expect(screen.getByText('Choose a unit.')).toBeInTheDocument();
    expect(screen.getByText('Enter a code of 1 to 20 characters.')).toBeInTheDocument();
    expect(screen.getByText('Choose the decimals.')).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
  });

  it('#504 TC5 a user who may only look can check a quantity and change nothing', async () => {
    renderMapping({ canSave: false });
    await savedPage();

    expect(screen.queryByRole('button', { name: 'Save changes' })).not.toBeInTheDocument();
    expect(codeOfRow(1)).toBeDisabled();
    await checkQuantity('1.5');
    expect(checkCard()).toHaveTextContent(/fits\./);
  });

  it('#504 TC5 says when the unit list could not be read and offers a retry', async () => {
    const onRetry = vi.fn();
    renderMapping({ units: [], unitsFailed: { onRetry } });
    await savedPage();

    expect(screen.getByText('The list of units could not be loaded.')).toBeInTheDocument();
    await press('Try again');

    expect(onRetry).toHaveBeenCalledOnce();
  });

  it('#504 TC5 axe finds no violation', async () => {
    const { container } = renderMapping();
    await savedPage();

    const results = await axe.run(container, { resultTypes: ['violations'] });

    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
