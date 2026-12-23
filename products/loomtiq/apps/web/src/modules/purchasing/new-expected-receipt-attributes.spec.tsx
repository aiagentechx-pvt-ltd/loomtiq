import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { purchasingCommandErrors } from '@loomtiq/contracts';
import {
  addPackage,
  chooseSupplier,
  enterDate,
  fillIn,
  memoryApi,
  openScreen,
  pickOption,
  pickType,
  saveButton,
  tickLine,
  typeInPackage,
  typeOf,
  wholeUnitLine,
} from './new-expected-receipt-fixtures';

beforeEach(() => localStorage.clear());
afterEach(cleanup);

const attributes = () =>
  within(screen.getByRole('group', { name: `Attributes of package 1, ${wholeUnitLine}` }));
const fillHeight = () => attributes().getByRole('textbox', { name: /^Fill height \(cm\)/ });
const bestBefore = () => attributes().getByRole('textbox', { name: /^Best before/ });
const typeFillHeight = (value: string) => fireEvent.change(fillHeight(), { target: { value } });
const pickAnswer = (attribute: string, answer: string) =>
  pickOption(attributes().getByRole('combobox', { name: attribute }), answer);

async function addDrum() {
  await addPackage();
  typeInPackage('Package number', 1, 'DR-1');
  typeInPackage('Quantity', 1, '4');
  await pickType(1, 'Drum');
}

describe('the attributes of a package type', () => {
  it('#40 TC1 a length and a date are sent as strings from the supplier', async () => {
    const api = memoryApi();
    const save = vi.spyOn(api, 'saveExpectedReceipt');
    const { onSaved } = openScreen(api);
    await fillIn();
    await addDrum();
    typeFillHeight('41.5');
    enterDate(bestBefore(), '2027-03-31');

    await userEvent.click(saveButton());

    await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
    expect(save.mock.calls[0]?.[0].lines[0]?.units[0]?.attributes).toEqual([
      { code: 'fill_height', value: '41.5', unit: 'CMT', source: 'supplier' },
      { code: 'best_before', value: '2027-03-31', source: 'supplier' },
    ]);
  });

  it('#40 TC1 a yes or no and a choice are sent, and one that is taken back is not', async () => {
    const api = memoryApi();
    const save = vi.spyOn(api, 'saveExpectedReceipt');
    openScreen(api);
    await fillIn();
    await addDrum();
    typeFillHeight('41.5');
    enterDate(bestBefore(), '2027-03-31');
    await pickAnswer('Sealed', 'No');
    await pickAnswer('Grade', 'Grade B');
    await pickAnswer('Grade', 'Not given');

    await userEvent.click(saveButton());

    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    const sent = save.mock.calls[0]?.[0].lines[0]?.units[0]?.attributes;
    expect(sent).toContainEqual({ code: 'sealed', value: 'false', source: 'supplier' });
    expect(sent?.map(({ code }) => code)).not.toContain('grade');
  });

  it('#40 TC2 a missing required value is named at its field and Save is off until it is given', async () => {
    openScreen(memoryApi());
    await fillIn();
    await addDrum();

    expect(fillHeight()).toBeRequired();
    expect(fillHeight()).toHaveAccessibleDescription('This package type needs a value here.');
    expect(bestBefore()).toHaveAccessibleDescription('This package type needs a value here.');
    expect(saveButton()).toBeDisabled();

    typeFillHeight('41.5');
    enterDate(bestBefore(), '2027-03-31');

    expect(saveButton()).toBeEnabled();
  });

  it('#40 TC2 too many decimals for the unit are refused, not rounded', async () => {
    openScreen(memoryApi());
    await fillIn();
    await addDrum();
    enterDate(bestBefore(), '2027-03-31');

    typeFillHeight('41.55');

    expect(fillHeight()).toHaveValue('41.55');
    expect(fillHeight()).toHaveAccessibleDescription('cm allows at most 1 decimals.');
    expect(saveButton()).toBeDisabled();
  });

  it('#40 TC3 another type keeps the shared value and says which one it removed', async () => {
    openScreen(memoryApi());
    await fillIn();
    await addDrum();
    typeFillHeight('41.5');
    enterDate(bestBefore(), '2027-03-31');

    await pickType(1, 'Carton');

    expect(bestBefore()).toHaveValue('31 Mar 2027');
    expect(attributes().queryByRole('textbox', { name: /^Fill height/ })).toBeNull();
    const notice = 'Removed, because the new type does not take them: Fill height.';
    expect(screen.getByText(notice)).toBeInTheDocument();

    await pickType(1, 'Box');
    expect(screen.queryByRole('group', { name: /^Attributes of package/ })).toBeNull();
    expect(screen.queryByText(notice)).toBeNull();
    expect(screen.getByText(/: Best before\.$/)).toBeInTheDocument();
  });
});

describe('the notice of removed values', () => {
  it('#40 TC3 can be closed, and a refusal of the save stays', async () => {
    const api = memoryApi();
    const { packageTypeUnknown } = purchasingCommandErrors;
    vi.spyOn(api, 'saveExpectedReceipt').mockResolvedValue({
      ok: false,
      failure: {
        ...packageTypeUnknown,
        fields: [{ field: 'lines.0.units.0.attributes', message: packageTypeUnknown.message }],
      },
    });
    openScreen(api);
    await fillIn();
    await addDrum();
    typeFillHeight('41.5');
    await pickType(1, 'Carton');
    await userEvent.click(saveButton());
    await waitFor(() => expect(typeOf(1)).toHaveAccessibleDescription(packageTypeUnknown.message));

    await userEvent.click(screen.getByRole('button', { name: 'close' }));

    await waitFor(() => expect(screen.queryByText(/: Fill height\.$/)).toBeNull());
    expect(typeOf(1)).toHaveAccessibleDescription(packageTypeUnknown.message);
  });
});

describe('accessibility of the attributes', () => {
  it.each(['light', 'dark'] as const)('#40 TC4 has no axe violations in %s', async (scheme) => {
    const { container } = openScreen(memoryApi(), { colorScheme: scheme });
    await chooseSupplier();
    await tickLine(wholeUnitLine);
    await addDrum();
    typeFillHeight('41.55');
    expect(attributes().getAllByRole('alert')).toHaveLength(2);

    const results = await axe.run(container, { resultTypes: ['violations'] });

    expect(results.violations).toEqual([]);
  });
});
