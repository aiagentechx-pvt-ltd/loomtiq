// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { newCommandId } from '@loomtiq/ui/form';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { DockScheduleCard, type DockScheduleCardProps } from './dock-schedule-card';
import { DockSlotDrawer } from './dock-slot-drawer';
import {
  gateSampleIds,
  gateSampleScheduleDate,
  heldReceiptChoice,
  slotReceiptChoices,
} from './gate-sample';
import { stubResizeObserver } from './gate-screen-fixture';
import { MemoryGateApi } from './memory-gate-api';

const { bookedSlot } = gateSampleIds;
const envelope = () => ({ commandId: newCommandId(), businessDate: gateSampleScheduleDate });
const freeReceipt = 'ER-7702 · SUP-002 Second Supplier';
const extraChoice = {
  expectedReceiptId: '0199b2a0-7c31-7abc-8def-210000000099',
  expectedReceiptNumber: 'ER-7799',
  supplier: { code: 'SUP-001', name: 'First Supplier' },
};
const extraReceipt = 'ER-7799 · SUP-001 First Supplier';
const slotOnDoor2 = /^DOCK-2 Dock 2: Booked/;

beforeEach(stubResizeObserver);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The sample schedule at 10:00: a slot from 13:00 to 14:30 on door 2 and a late one on door 3. */
function scheduleApi(): MemoryGateApi {
  return new MemoryGateApi({
    withSampleSchedule: true,
    choices: [heldReceiptChoice, extraChoice, ...slotReceiptChoices],
    now: () => new Date(`${gateSampleScheduleDate}T10:00:00.000Z`),
  });
}

function renderCard(api: MemoryGateApi, props: Partial<DockScheduleCardProps> = {}) {
  return render(
    createElement(UiKitProvider, {
      timeZone: 'UTC',
      children: createElement(DockScheduleCard, {
        api,
        slotDate: gateSampleScheduleDate,
        canBook: true,
        canEdit: true,
        canCancel: true,
        receiptChoices: [heldReceiptChoice, extraChoice, ...slotReceiptChoices],
        ...props,
      }),
    }),
  );
}

async function openDrawer(button: string | RegExp): Promise<HTMLElement> {
  fireEvent.click(await screen.findByRole('button', { name: button }));
  return screen.findByRole('dialog');
}

const bookOnDoor2 = () => openDrawer('Book a slot on DOCK-2 Dock 2');

const textOf = (drawer: HTMLElement, name: RegExp) =>
  within(drawer).getByRole<HTMLInputElement>('textbox', { name });

function typeTimes(drawer: HTMLElement, start: string, end: string) {
  fireEvent.change(textOf(drawer, /^Start/), { target: { value: start } });
  fireEvent.change(textOf(drawer, /^End/), { target: { value: end } });
}

async function chooseReceipts(drawer: HTMLElement, titles: readonly string[]) {
  fireEvent.mouseDown(within(drawer).getByRole('combobox', { name: /^Expected receipts/ }));
  for (const title of titles) fireEvent.click(await screen.findByTitle(title));
}

function press(container: HTMLElement, name: string) {
  fireEvent.click(within(container).getByRole('button', { name: new RegExp(`${name}$`) }));
}

/** Presses Cancel slot in the drawer and gives the question it asks. */
async function askToCancel(drawer: HTMLElement): Promise<HTMLElement> {
  press(drawer, 'Cancel slot');
  // Not by its name: in tests the drawer and the question share one generated title id.
  const question = (await screen.findByText('Cancel this slot?')).closest<HTMLElement>(
    '[role="dialog"]',
  );
  if (!question) throw new Error('The question is not in a dialog.');
  return question;
}

/** Door 2 from 09:00 to 10:00 with one free receipt, typed and not sent. */
async function filledBooking(api: MemoryGateApi): Promise<HTMLElement> {
  renderCard(api);
  const drawer = await bookOnDoor2();
  typeTimes(drawer, '09:00', '10:00');
  await chooseReceipts(drawer, [freeReceipt]);
  return drawer;
}

/** Another person moves the slot of door 2 to 15:00 while it is open. */
async function moveMeanwhile(api: MemoryGateApi) {
  const slot = await api.dockSlot(bookedSlot);
  if (!slot) throw new Error('The sample has no slot on door 2.');
  await api.changeDockSlot({
    ...envelope(),
    dockSlotId: slot.id,
    expectedVersion: slot.version,
    dockDoorId: slot.dockDoor.id,
    slotDate: slot.slotDate,
    startTime: '15:00',
    endTime: '16:00',
    expectedReceiptIds: slot.expectedReceipts.map(({ id }) => id),
  });
}

describe('dock slot drawer', () => {
  it('#2036 TC1 books a slot, and the schedule shows it', async () => {
    renderCard(scheduleApi());
    const drawer = await bookOnDoor2();
    typeTimes(drawer, '09:00', '10:00');
    await chooseReceipts(drawer, [freeReceipt, extraReceipt]);
    press(drawer, 'Book');

    expect(
      await screen.findByRole('button', {
        name: /^DOCK-2 Dock 2: .*ER-7702, ER-7799\s*09:00 to 10:00$/,
      }),
    ).not.toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('#2036 TC2 says on the end that it must be after the start, and sends nothing', async () => {
    const api = scheduleApi();
    const bookDockSlot = vi.spyOn(api, 'bookDockSlot');
    const drawer = await filledBooking(api);
    typeTimes(drawer, '10:00', '09:00');
    press(drawer, 'Book');

    expect(await within(drawer).findByText(/^The end must be after the start/)).not.toBeNull();
    expect(textOf(drawer, /^End/).getAttribute('aria-invalid')).toBe('true');
    expect(bookDockSlot).not.toHaveBeenCalled();
  });

  it('#2036 says on each empty field what it needs', async () => {
    renderCard(scheduleApi());
    const drawer = await bookOnDoor2();
    press(drawer, 'Book');

    expect(await within(drawer).findAllByText(/^Enter a time as HH:MM/)).toHaveLength(2);
    expect(within(drawer).getByText('Choose at least one expected receipt.')).not.toBeNull();
  });

  it('#2036 TC3 says which door is taken in that time', async () => {
    const drawer = await filledBooking(scheduleApi());
    typeTimes(drawer, '14:00', '15:00');
    press(drawer, 'Book');

    expect(
      await within(drawer).findByText(
        'DOCK-2 Dock 2 is already booked in the time 14:00 to 15:00.',
      ),
    ).not.toBeNull();
  });

  it.each([
    { receipts: [], words: 'ER-7703 already has a booked slot.' },
    {
      receipts: [freeReceipt],
      words: 'One of these already has a booked slot: ER-7702, ER-7703.',
    },
  ])('#2036 TC4 says "$words"', async ({ receipts, words }) => {
    renderCard(scheduleApi());
    const drawer = await bookOnDoor2();
    typeTimes(drawer, '09:00', '10:00');
    await chooseReceipts(drawer, [...receipts, 'ER-7703 · SUP-001 First Supplier']);
    press(drawer, 'Book');

    expect(await within(drawer).findByText(words)).not.toBeNull();
  });

  it('#2036 changes the times of a slot', async () => {
    const api = scheduleApi();
    renderCard(api);
    const drawer = await openDrawer(slotOnDoor2);
    typeTimes(drawer, '11:00', '12:00');
    press(drawer, 'Change');

    expect(await screen.findByRole('button', { name: /11:00 to 12:00$/ })).not.toBeNull();
    expect(await api.dockSlot(bookedSlot)).toMatchObject({ startTime: '11:00', version: 2 });
  });

  it('#2036 cancels a slot after asking once', async () => {
    const api = scheduleApi();
    renderCard(api);
    const drawer = await openDrawer(slotOnDoor2);
    const question = await askToCancel(drawer);
    expect((await api.dockSlot(bookedSlot))?.status).toBe('booked');
    press(question, 'Cancel slot');

    await waitFor(() => expect(screen.queryByRole('button', { name: slotOnDoor2 })).toBeNull());
    expect((await api.dockSlot(bookedSlot))?.status).toBe('cancelled');
  });

  it.each([
    { keys: { canEdit: true, canCancel: false }, shown: 'Change', hidden: 'Cancel slot' },
    { keys: { canEdit: false, canCancel: true }, shown: 'Cancel slot', hidden: 'Change' },
  ])('#2036 TC5 shows $shown and not $hidden to a person who may only do that', async (person) => {
    renderCard(scheduleApi(), person.keys);
    const drawer = await openDrawer(slotOnDoor2);

    expect(within(drawer).getByRole('button', { name: person.shown })).not.toBeNull();
    expect(within(drawer).queryByRole('button', { name: person.hidden })).toBeNull();
  });

  it('#2036 TC6 shows the slot as it is now when it changed meanwhile', async () => {
    const api = scheduleApi();
    renderCard(api);
    const drawer = await openDrawer(slotOnDoor2);
    await moveMeanwhile(api);
    typeTimes(drawer, '11:00', '12:00');
    press(drawer, 'Change');

    expect(await within(drawer).findByText(/^The slot changed after you opened it/)).not.toBeNull();
    expect(textOf(drawer, /^Start/).value).toBe('15:00');

    typeTimes(drawer, '11:00', '12:00');
    press(drawer, 'Change');
    expect(await screen.findByRole('button', { name: /11:00 to 12:00$/ })).not.toBeNull();
  });

  it('#2036 TC6 cancels nothing when the slot changed meanwhile', async () => {
    const api = scheduleApi();
    renderCard(api);
    const drawer = await openDrawer(slotOnDoor2);
    await moveMeanwhile(api);
    press(await askToCancel(drawer), 'Cancel slot');

    expect(await within(drawer).findByText(/^The slot changed after you opened it/)).not.toBeNull();
    expect((await api.dockSlot(bookedSlot))?.status).toBe('booked');
  });

  it('#2036 TC6 drops what an earlier refusal said when the slot is shown as it is now', async () => {
    const api = scheduleApi();
    await api.bookDockSlot({
      ...envelope(),
      dockDoorId: gateSampleIds.dockDoorOther,
      slotDate: gateSampleScheduleDate,
      startTime: '09:00',
      endTime: '10:00',
      expectedReceiptIds: [heldReceiptChoice.expectedReceiptId],
    });
    renderCard(api);
    const drawer = await openDrawer(/^DOCK-2 Dock 2: Booked.*13:00/);
    typeTimes(drawer, '09:00', '10:00');
    press(drawer, 'Change');
    await within(drawer).findByText(/is already booked in the time/);
    await moveMeanwhile(api);
    press(await askToCancel(drawer), 'Cancel slot');

    await within(drawer).findByText(/^The slot changed after you opened it/);
    await waitFor(() =>
      expect(within(drawer).queryByText(/is already booked in the time/)).toBeNull(),
    );
  });

  it('#2036 TC7 sends the same booking again after its answer was lost', async () => {
    const api = scheduleApi();
    const bookDockSlot = vi.spyOn(api, 'bookDockSlot').mockRejectedValueOnce(new Error('offline'));
    const drawer = await filledBooking(api);
    press(drawer, 'Book');
    await within(drawer).findByText(/result is not known/);
    press(drawer, 'Book');
    await waitFor(() => expect(bookDockSlot).toHaveBeenCalledTimes(2));

    const [first, second] = bookDockSlot.mock.calls;
    expect(second).toEqual(first);
  });

  it('#2036 TC7 sends the same change again after its answer was lost, and offers no cancel', async () => {
    const api = scheduleApi();
    const changeDockSlot = vi
      .spyOn(api, 'changeDockSlot')
      .mockRejectedValueOnce(new Error('offline'));
    renderCard(api);
    const drawer = await openDrawer(slotOnDoor2);
    typeTimes(drawer, '11:00', '12:00');
    press(drawer, 'Change');
    await within(drawer).findByText(/result is not known/);
    const cancelSlot = within(drawer).getByRole<HTMLButtonElement>('button', {
      name: 'Cancel slot',
    });
    expect(cancelSlot.disabled).toBe(true);

    press(drawer, 'Change');
    await waitFor(() => expect(changeDockSlot).toHaveBeenCalledTimes(2));
    const [first, second] = changeDockSlot.mock.calls;
    expect(second).toEqual(first);
  });

  it('#2036 TC7 sends only the same cancellation again after its answer was lost', async () => {
    const api = scheduleApi();
    const cancelDockSlot = vi
      .spyOn(api, 'cancelDockSlot')
      .mockRejectedValueOnce(new Error('offline'));
    renderCard(api);
    const drawer = await openDrawer(slotOnDoor2);
    press(await askToCancel(drawer), 'Cancel slot');
    await within(drawer).findByText(/result is not known/);
    expect(within(drawer).queryByRole('button', { name: 'Change' })).toBeNull();

    press(await askToCancel(drawer), 'Cancel slot');
    await waitFor(() => expect(cancelDockSlot).toHaveBeenCalledTimes(2));
    const [first, second] = cancelDockSlot.mock.calls;
    expect(second).toEqual(first);
  });

  it('#2036 TC8 shows an arrived slot read-only and without an action', async () => {
    const api = scheduleApi();
    const slot = await api.dockSlot(bookedSlot);
    if (!slot) throw new Error('The sample has no slot on door 2.');
    render(
      createElement(UiKitProvider, {
        timeZone: 'UTC',
        children: createElement(DockSlotDrawer, {
          api,
          opened: { kind: 'booked', slot: { ...slot, status: 'arrived' } },
          doors: [],
          receiptChoices: [],
          canEdit: true,
          canCancel: true,
          onClose: vi.fn(),
          onSaved: vi.fn(),
        }),
      }),
    );
    const drawer = await screen.findByRole('dialog');
    const fields = [
      ...within(drawer).getAllByRole<HTMLInputElement>('textbox'),
      ...within(drawer).getAllByRole<HTMLInputElement>('combobox'),
    ];

    expect(fields.map((field) => field.disabled)).toEqual(fields.map(() => true));
    expect(within(drawer).queryByRole('button', { name: /Change|Cancel slot/ })).toBeNull();
    expect(within(drawer).getByText(/^The vehicle of this slot has arrived/)).not.toBeNull();
  });

  it('#2036 TC9 stops at ten receipts and says so', async () => {
    const receiptChoices = Array.from({ length: 11 }, (_, index) => ({
      expectedReceiptId: `receipt-${index}`,
      expectedReceiptNumber: `ER-${index}`,
    }));
    renderCard(scheduleApi(), { receiptChoices });
    const drawer = await bookOnDoor2();
    const numbers = receiptChoices.map((choice) => choice.expectedReceiptNumber);
    await chooseReceipts(drawer, numbers.slice(0, 10));
    // The list draws only what is in view, so the last one is searched for.
    fireEvent.change(within(drawer).getByRole('combobox', { name: /^Expected receipts/ }), {
      target: { value: 'ER-10' },
    });
    fireEvent.click(await screen.findByTitle('ER-10'));

    expect(await within(drawer).findByText(/^A slot takes up to 10 receipts/)).not.toBeNull();
    expect(within(drawer).getAllByRole('button', { name: /^Remove ER-/ })).toHaveLength(10);

    // The limit is no longer the message once the ten are sent.
    press(drawer, 'Book');
    await waitFor(() =>
      expect(within(drawer).queryByText(/^A slot takes up to 10 receipts/)).toBeNull(),
    );
  });

  it('#2036 TC10 gives the focus back to the schedule when the drawer closes', async () => {
    const { container } = renderCard(scheduleApi());
    const drawer = await openDrawer(slotOnDoor2);
    fireEvent.click(within(drawer).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const card = document.activeElement;
    expect(container.contains(card)).toBe(true);
    expect(card?.textContent).toContain('Dock schedule');
  });

  it('#2036 TC10 has no axe violations', async () => {
    renderCard(scheduleApi());
    const drawer = await bookOnDoor2();
    press(drawer, 'Book');
    await within(drawer).findAllByText(/^Enter a time/);
    const results = await axe.run(drawer, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
