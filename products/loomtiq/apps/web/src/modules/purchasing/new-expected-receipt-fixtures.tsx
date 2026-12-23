import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi } from 'vitest';
import {
  MemoryPurchasingApi,
  NewExpectedReceipt,
  receivingSamplePeople,
  type NewExpectedReceiptProps,
  type PurchasingApi,
} from '@loomtiq/purchasing/ui';
import { SignedIn } from '../signed-in';

export const memoryApi = () =>
  new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });

const kilograms: NewExpectedReceiptProps['weightUnits'] = {
  load: { kind: 'ready', units: [{ code: 'KGM', name: 'Kilogram', decimals: 3 }] },
  retry: () => undefined,
};

interface ScreenOptions {
  onSaved?: () => void;
  onBack?: () => void;
  weightUnits?: NewExpectedReceiptProps['weightUnits'];
  colorScheme?: 'light' | 'dark';
}

export function openScreen(
  api: PurchasingApi,
  { onSaved = vi.fn(), onBack = vi.fn(), weightUnits = kilograms, colorScheme }: ScreenOptions = {},
) {
  cleanup();
  const { container } = render(
    <SignedIn colorScheme={colorScheme}>
      <NewExpectedReceipt api={api} weightUnits={weightUnits} onSaved={onSaved} onBack={onBack} />
    </SignedIn>,
  );
  return { container, onSaved, onBack };
}

export async function pickOption(list: HTMLElement, label: string) {
  fireEvent.mouseDown(list);
  const option = (await screen.findAllByTitle(label)).at(-1);
  if (!option) throw new Error(`The list does not offer ${label}.`);
  await userEvent.click(option);
}

export async function pickSupplier(name: string) {
  await pickOption(await screen.findByRole('combobox', { name: /Supplier/ }), name);
}

/** The sample supplier with one line in a unit counted whole and one in a unit with six decimals. */
export async function chooseSupplier(name = 'SUP-002 Second Supplier') {
  await pickSupplier(name);
  await screen.findByRole('table', { name: 'Open order lines' });
}

export const wholeUnitLine = 'PO-0013 line 1';
export const tickLine = (line: string) =>
  userEvent.click(screen.getByRole('checkbox', { name: `Use ${line}` }));
export const quantityOf = (line: string) =>
  screen.getByRole('textbox', { name: `Quantity of ${line}` });
export const typeQuantity = (line: string, value: string) =>
  fireEvent.change(quantityOf(line), { target: { value } });
export const saveButton = () => screen.getByRole('button', { name: /Save and submit$/ });
export const arrivalDate = () => screen.getByRole('textbox', { name: /Arrival date/ });

export function enterDate(box: HTMLElement, date: string) {
  fireEvent.mouseDown(box);
  fireEvent.change(box, { target: { value: date } });
  fireEvent.keyDown(box, { key: 'Enter', keyCode: 13 });
}

export const addPackage = (line = wholeUnitLine) =>
  userEvent.click(screen.getByRole('button', { name: `Add package to ${line}` }));
export const boxOf = (column: string, number: number, line = wholeUnitLine) =>
  screen.getByRole('textbox', { name: `${column} of package ${number}, ${line}` });
export const typeInPackage = (column: string, number: number, value: string) =>
  fireEvent.change(boxOf(column, number), { target: { value } });
export const typeOf = (number: number) =>
  screen.getByRole('combobox', { name: `Type of package ${number}, ${wholeUnitLine}` });
export const pickType = (number: number, label: string) => pickOption(typeOf(number), label);

export async function fillIn() {
  await chooseSupplier();
  await tickLine(wholeUnitLine);
  enterDate(arrivalDate(), '2026-12-28');
}
