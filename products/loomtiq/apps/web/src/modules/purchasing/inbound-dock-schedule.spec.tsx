import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { InboundBoardRow } from '@loomtiq/contracts';
import { createGateSample, MemoryGateApi } from '@loomtiq/gate/ui';
import { MemoryPurchasingReadApi } from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { sessionGrants } from '../../test/session-grants';
import InboundPage from './inbound-page';

/** What the page's clients answer from. */
const memoryApis = vi.hoisted(
  (): { ofPurchasing: MemoryPurchasingReadApi | null; ofGate: MemoryGateApi | null } => ({
    ofPurchasing: null,
    ofGate: null,
  }),
);

vi.mock('@loomtiq/gate/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/gate/ui')>()),
  httpGateApi: () => memoryApis.ofGate,
}));
vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing/ui')>()),
  httpPurchasingApi: () => memoryApis.ofPurchasing,
}));
vi.mock('../../session/session', async () => {
  const { sessionModule } = await import('../../test/session-grants');
  return sessionModule;
});

/** The day and the hour of the gate's sample schedule. */
const now = new Date('2026-12-01T10:00:00.000Z');
const showPageAgain = () => fireEvent(document, new Event('visibilitychange'));
const { choice: receiptOnDoor1 } = createGateSample();
const freeReceipt = {
  expectedReceiptId: '0199b2a0-7c31-7abc-8def-000000000077',
  expectedReceiptNumber: 'ER-7790',
  supplier: receiptOnDoor1.supplier,
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  sessionGrants.grants = [];
});

/** Opens the inbound page for a person with these actions on dock slots. */
async function openPage(
  slotActions: string[],
  prepare: (gate: MemoryGateApi) => void = () => undefined,
) {
  sessionGrants.grants = [
    { module: 'purchasing', menu: 'expected-receipt', actions: ['view'] },
    { module: 'gate', menu: 'dock-slot', actions: slotActions },
  ];
  const [sample] = (await new MemoryPurchasingReadApi().inboundBoard({ pageSize: 1 })).rows;
  if (!sample) throw new Error('The sample board has no row.');
  const rows: InboundBoardRow[] = [
    {
      ...sample,
      expectedReceiptId: receiptOnDoor1.expectedReceiptId,
      expectedReceiptNumber: receiptOnDoor1.expectedReceiptNumber,
      stage: 'unloading',
    },
    {
      ...sample,
      expectedReceiptId: freeReceipt.expectedReceiptId,
      expectedReceiptNumber: freeReceipt.expectedReceiptNumber,
      stage: 'expected',
    },
  ];
  const gate = new MemoryGateApi({
    withSampleSchedule: true,
    choices: [receiptOnDoor1, freeReceipt],
    now: () => now,
  });
  prepare(gate);
  memoryApis.ofGate = gate;
  memoryApis.ofPurchasing = new MemoryPurchasingReadApi(rows);
  const readBoard = vi.spyOn(memoryApis.ofPurchasing, 'inboundBoard');
  const readSchedule = vi.spyOn(gate, 'dockSchedule');
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter>
        <InboundPage />
      </MemoryRouter>
    </UiKitProvider>,
  );
  await screen.findByRole('table', { name: 'Inbound' });
  return { readBoard, readSchedule };
}

const barsOf = (door: string) => screen.findByRole('list', { name: door });

describe('dock schedule on the inbound page', () => {
  // #2037 TC7 (the existing cases still pass) is covered by the other inbound specs.
  it('#2037 TC1 shows the clerk the schedule of the branch date, and offers Book', async () => {
    const { readSchedule } = await openPage(['view', 'save', 'edit', 'cancel']);

    expect((await barsOf('DOCK-2 Dock 2')).textContent).toContain('Booked · ER-7703');
    expect(screen.getByRole('button', { name: 'Book a slot on DOCK-2 Dock 2' })).toBeEnabled();
    expect(readSchedule).toHaveBeenCalledWith({ slotDate: '2026-12-01' });
    expect(screen.queryByText('Dock booking is not set up yet')).toBeNull();
  });

  it('#2037 TC2 shows the guard the schedule without Book', async () => {
    const { readBoard } = await openPage(['view']);

    expect(await barsOf('DOCK-2 Dock 2')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Book/ })).toBeNull();
    expect(readBoard).not.toHaveBeenCalledWith(expect.objectContaining({ stage: 'expected' }));
  });

  it('#2037 TC3 shows no card and asks for nothing without a key', async () => {
    const { readBoard, readSchedule } = await openPage([]);

    expect(screen.queryByText(/Dock schedule/)).toBeNull();
    expect(readSchedule).not.toHaveBeenCalled();
    expect(readBoard).toHaveBeenCalledTimes(1);
  });

  it('#2037 TC4 shows the board, and an error on the card, when the schedule cannot be read', async () => {
    await openPage(['view'], (gate) => {
      vi.spyOn(gate, 'dockSchedule').mockRejectedValue(new Error('down'));
    });

    expect(await screen.findByText('The dock schedule could not be loaded.')).toBeInTheDocument();
    expect(screen.getByRole('table', { name: 'Inbound' })).toBeInTheDocument();
  });

  it('#2037 TC5 shows a slot after it is booked, and does not read the board again', async () => {
    const { readBoard } = await openPage(['view', 'save']);
    fireEvent.click(await screen.findByRole('button', { name: 'Book a slot on DOCK-2 Dock 2' }));
    const drawer = await screen.findByRole('dialog');
    const readsBefore = readBoard.mock.calls.length;
    const type = (name: RegExp, value: string) =>
      fireEvent.change(within(drawer).getByRole('textbox', { name }), { target: { value } });
    type(/^Start/, '09:00');
    type(/^End/, '10:00');
    fireEvent.mouseDown(within(drawer).getByRole('combobox', { name: /^Expected receipts/ }));
    fireEvent.click(await screen.findByTitle(new RegExp(`^${freeReceipt.expectedReceiptNumber}`)));
    fireEvent.click(within(drawer).getByRole('button', { name: /Book$/ }));

    await waitFor(async () =>
      expect((await barsOf('DOCK-2 Dock 2')).textContent).toContain(
        freeReceipt.expectedReceiptNumber,
      ),
    );
    expect(readBoard).toHaveBeenCalledTimes(readsBefore);
  });

  it('#2037 TC6 says that the vehicle on a door unloads, from the stage of its receipt', async () => {
    await openPage(['view']);

    await waitFor(async () =>
      expect((await barsOf('DOCK-1 Dock 1')).textContent).toContain('Unloading · TRK-4471'),
    );
  });

  it('#2037 says that a vehicle unloads when the unloading starts while the page is open', async () => {
    const { readBoard } = await openPage(['view']);
    const unloading = await readBoard.mock.results.at(-1)?.value;
    readBoard.mockResolvedValue({ rows: [], nextPageToken: null });
    showPageAgain();
    await waitFor(async () =>
      expect((await barsOf('DOCK-1 Dock 1')).textContent).toContain('On the door'),
    );

    readBoard.mockResolvedValue(unloading);
    showPageAgain();
    await waitFor(async () =>
      expect((await barsOf('DOCK-1 Dock 1')).textContent).toContain('Unloading'),
    );
  });

  it('#2037 moves to the next day after midnight at the branch', async () => {
    const { readSchedule } = await openPage(['view']);
    await barsOf('DOCK-2 Dock 2');

    vi.setSystemTime(new Date('2026-12-02T00:01:00.000Z'));
    showPageAgain();

    await waitFor(() => expect(readSchedule).toHaveBeenCalledWith({ slotDate: '2026-12-02' }));
  });
});
