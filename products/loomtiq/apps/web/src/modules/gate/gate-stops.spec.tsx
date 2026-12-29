import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GateStopSummary } from '@loomtiq/contracts';
import { MemoryGateApi } from '@loomtiq/gate/ui';
import { MemoryPurchasingApi, receivingSamplePeople } from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import GatePage from './gate-page';

const host = vi.hoisted(
  (): {
    menus: MenuResponse['menus'];
    gate: MemoryGateApi | null;
    purchasing: MemoryPurchasingApi | null;
  } => ({ menus: [], gate: null, purchasing: null }),
);

vi.mock('@loomtiq/gate/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/gate/ui')>()),
  httpGateApi: () => host.gate,
}));
vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/purchasing/ui')>()),
  httpPurchasingApi: () => host.purchasing,
}));
vi.mock('../../session/session', () => ({ useSession: () => ({ menu: { menus: host.menus } }) }));

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
});

const guard = [
  { module: 'gate', menu: 'visit', actions: ['view', 'save', 'edit'] },
  { module: 'gate', menu: 'stop', actions: ['view', 'save'] },
];
const supervisor = [
  { module: 'gate', menu: 'visit', actions: ['view', 'save', 'edit'] },
  { module: 'gate', menu: 'stop', actions: ['view', 'save', 'edit'] },
];
const withoutStops = [{ module: 'gate', menu: 'visit', actions: ['view', 'save'] }];

/** Opens the gate page with one vehicle held; `newestStop` is what the board says about its first receipt. */
async function openPage(
  menus: MenuResponse['menus'],
  {
    prepare = () => undefined,
    newestStop = null,
  }: { prepare?: (gate: MemoryGateApi) => void; newestStop?: GateStopSummary | null } = {},
) {
  const purchasing = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
  const board = await purchasing.inboundBoard({ pageSize: 50, stage: 'expected' });
  const readBoard = vi.spyOn(purchasing, 'inboundBoard').mockResolvedValue({
    ...board,
    rows: board.rows.map((row, index) => (index === 0 ? { ...row, gateStop: newestStop } : row)),
  });
  const gate = new MemoryGateApi({ withSampleStop: true });
  const heldStops = vi.spyOn(gate, 'stops');
  const readReasons = vi.spyOn(gate, 'stopReasons');
  prepare(gate);
  Object.assign(host, { menus, gate, purchasing });
  // The page reads the weight units itself. This spec needs none.
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(Response.json({ ['data']: { rows: [], total: 0, page: 1, pageSize: 100 } })),
    ),
  );
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter>
        <GatePage />
      </MemoryRouter>
    </UiKitProvider>,
  );
  await screen.findByRole('button', { name: 'Gate in' });
  return {
    board,
    heldStops,
    readBoard,
    readReasons,
    stoppedReceipt: board.rows[0]?.expectedReceiptNumber ?? '',
  };
}

const reasonsNotRead = 'The stop reasons could not be read.';

const button = (name: string) => screen.queryByRole('button', { name });

const turnedAway: GateStopSummary = {
  gateStopId: '0199b2a0-7c31-7abc-8def-0000000000e1',
  status: 'turned_away',
  reasonCode: 'seal_broken',
  reasonLabel: 'Seal broken',
  stoppedAt: '2026-12-01T09:00:00.000Z',
  decidedAt: '2026-12-01T09:40:00.000Z',
};

describe('stops on the gate page', () => {
  // #2013 TC6 (the existing cases still pass) is covered by gate-page.spec.tsx.
  it('#2013 TC1 lets the guard hold a vehicle and not reject it', async () => {
    await openPage(guard);

    expect(button('Hold vehicle')).toBeInTheDocument();
    expect(button('Reject vehicle')).toBeNull();
  });

  it('#2013 TC2 lets the supervisor hold, reject, and let in a held vehicle', async () => {
    await openPage(supervisor);

    expect(button('Hold vehicle')).toBeInTheDocument();
    expect(button('Reject vehicle')).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: /^Let in/ })).toBeInTheDocument();
  });

  it('#2013 TC3 #2285 TC1 opens with a read error on the hold card when the reasons cannot be read', async () => {
    await openPage(guard, {
      prepare: (gate) => vi.spyOn(gate, 'stopReasons').mockRejectedValue(new Error('down')),
    });

    expect(screen.getByText(reasonsNotRead)).toBeInTheDocument();
    expect(button('Try again')).toBeInTheDocument();
    expect(button('Hold vehicle')).toBeNull();
    expect(screen.queryByText(/No stop reasons are available/)).toBeNull();
  });

  it('#2285 TC2 opens the hold card once a retry answers, and keeps the gate-in that was typed', async () => {
    await openPage(guard, {
      prepare: (gate) => vi.spyOn(gate, 'stopReasons').mockRejectedValueOnce(new Error('down')),
    });
    const vehicle = screen.getByRole('textbox', { name: /^Vehicle/ });
    fireEvent.change(vehicle, { target: { value: 'TRK-9001' } });

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('button', { name: 'Hold vehicle' })).toBeEnabled();
    expect(screen.queryByText(reasonsNotRead)).toBeNull();
    expect(vehicle).toHaveValue('TRK-9001');
  });

  it('#2285 TC3 keeps the error when the retry fails too', async () => {
    const { readReasons } = await openPage(guard, {
      prepare: (gate) => vi.spyOn(gate, 'stopReasons').mockRejectedValue(new Error('down')),
    });

    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Try again' })));

    expect(readReasons).toHaveBeenCalledTimes(2);
    expect(screen.getByText(reasonsNotRead)).toBeInTheDocument();
  });

  it('#2285 TC4 still says that no reasons are available when the edition has none', async () => {
    await openPage(guard, {
      prepare: (gate) => vi.spyOn(gate, 'stopReasons').mockResolvedValue([]),
    });

    expect(button('Hold vehicle')).toBeDisabled();
    expect(screen.getByText(/No stop reasons are available/)).toBeInTheDocument();
    expect(screen.queryByText(reasonsNotRead)).toBeNull();
  });

  it('#2285 shows no hold card to a person who may not view stops, and does not ask for the reasons', async () => {
    const { readReasons } = await openPage([
      { module: 'gate', menu: 'visit', actions: ['view', 'save'] },
      { module: 'gate', menu: 'stop', actions: ['save', 'edit'] },
    ]);

    expect(readReasons).not.toHaveBeenCalled();
    expect(button('Hold vehicle')).toBeNull();
    expect(screen.queryByText(/No stop reasons are available/)).toBeNull();
  });

  it('#2013 TC4 asks for no held vehicle and no reason without the key', async () => {
    const { heldStops, readReasons } = await openPage(withoutStops);

    expect(heldStops).not.toHaveBeenCalled();
    expect(readReasons).not.toHaveBeenCalled();
  });

  it('#2013 TC5 shows the newest stop beside its receipt, and none beside the others', async () => {
    const { stoppedReceipt } = await openPage(guard, {
      newestStop: turnedAway,
    });

    // The gate-in card and the hold card each offer the receipts.
    const boxes = screen.getAllByRole('checkbox', { name: new RegExp(stoppedReceipt) });
    for (const box of boxes) {
      expect(box).toHaveAccessibleDescription('Turned away 1 Dec 2026, 09:40: Seal broken');
    }
    expect(screen.getAllByText(/^(Turned away|Held) \d/)).toHaveLength(boxes.length);
  });

  it('#2013 shows a stop made after the page opened, and keeps the receipts it knows', async () => {
    const { board, readBoard } = await openPage(guard);
    const receipts = screen.getAllByRole('checkbox').length;
    readBoard.mockResolvedValue({
      ...board,
      rows: board.rows.slice(0, 1).map((row) => ({ ...row, gateStop: turnedAway })),
    });

    fireEvent(document, new Event('visibilitychange'));

    expect((await screen.findAllByText(/^Turned away/)).length).toBeGreaterThan(0);
    expect(screen.getAllByRole('checkbox')).toHaveLength(receipts);
  });
});
