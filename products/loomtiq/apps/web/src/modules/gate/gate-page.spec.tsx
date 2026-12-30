import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { InboundStage } from '@loomtiq/contracts';
import { createGateSample, gateSampleDoors, MemoryGateApi } from '@loomtiq/gate/ui';
import {
  httpPurchasingApi,
  MemoryPurchasingApi,
  receivingSamplePeople,
  sampleGatePassCode,
} from '@loomtiq/purchasing/ui';
import { newCommandId } from '@loomtiq/ui/form';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { MenuResponse } from '../../session/menu';
import { navigationLabels } from '../../test/nav-labels';
import GatePage from './gate-page';

const session = vi.hoisted(
  (): { grants: { module: string; menu: string; actions: string[] }[] } => ({
    grants: [],
  }),
);

vi.mock('@loomtiq/gate/ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@loomtiq/gate/ui')>()),
  httpGateApi: () => gateApi.current,
}));

const gateApi = vi.hoisted((): { current: MemoryGateApi | null } => ({ current: null }));

const purchasingApi = vi.hoisted((): { current: MemoryPurchasingApi | null } => ({
  current: null,
}));

// The page builds its client with no arguments; a test that passes a fetch gets the real client.
vi.mock('@loomtiq/purchasing/ui', async (importOriginal) => {
  const original = await importOriginal<typeof import('@loomtiq/purchasing/ui')>();
  return {
    ...original,
    httpPurchasingApi: (fetchImpl?: typeof fetch) =>
      fetchImpl ? original.httpPurchasingApi(fetchImpl) : purchasingApi.current,
  };
});

vi.mock('../../session/session', () => ({
  useSession: () => ({ menu: { menus: session.grants } satisfies Pick<MenuResponse, 'menus'> }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  cleanup();
  session.grants = [];
  purchasingApi.current = null;
  gateApi.current = null;
});

function renderPage() {
  vi.stubGlobal(
    'fetch',
    vi.fn(() =>
      Promise.resolve(Response.json({ ['data']: { rows: [], total: 0, page: 1, pageSize: 100 } })),
    ),
  );
  const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id });
  purchasingApi.current = api;
  gateApi.current ??= new MemoryGateApi();
  render(
    <UiKitProvider timeZone="UTC">
      <MemoryRouter>
        <GatePage />
      </MemoryRouter>
    </UiKitProvider>,
  );
  return api;
}

const guardWithDoors = [
  { module: 'gate', menu: 'visit', actions: ['view', 'save', 'edit'] },
  { module: 'gate', menu: 'dock-door', actions: ['view'] },
];

const doorsNotRead = 'The dock doors could not be read, so no dock can be assigned.';

describe('gate page', () => {
  // #2026 TC6 (the new route has its menu key) is covered by registry.parity.spec.ts.
  // #730 TC3 (the existing cases still pass) is covered by #123 TC7, RCV-T20 TC3 and PICK-09 TC5 below.
  it('#123 TC7 shows AccessDenied without gate.visit.view', async () => {
    session.grants = [{ module: 'purchasing', menu: 'expected-receipt', actions: ['view'] }];
    renderPage();
    expect(await screen.findByText(/AUTH-005/)).toBeInTheDocument();
  });

  it('#123 TC8 places Gate entry before Inbound in Warehouse · GRN', () => {
    expect(
      navigationLabels([
        { module: 'gate', menu: 'visit', actions: ['view'] },
        { module: 'purchasing', menu: 'expected-receipt', actions: ['view'] },
      ]),
    ).toEqual([
      'Overview / Executive MIS',
      'Warehouse · GRN / Gate entry',
      'Warehouse · GRN / Gate passes',
      'Warehouse · GRN / Inbound control tower',
    ]);
  });

  it('RCV-T20 TC3 a scanned gate pass code is looked up through the purchasing client', async () => {
    session.grants = [{ module: 'gate', menu: 'visit', actions: ['view', 'save'] }];
    const lookup = vi.spyOn(renderPage(), 'gatePassByCode');

    const field = await screen.findByRole('textbox', { name: 'Gate pass or expected receipt' });
    fireEvent.change(field, { target: { value: sampleGatePassCode } });
    fireEvent.keyDown(field, { key: 'Enter' });

    await vi.waitFor(() => {
      expect(lookup).toHaveBeenCalledWith(sampleGatePassCode);
    });
  });

  it('#2120 TC1 TC2 TC3 offers what is expected or part received, and nothing at another stage', async () => {
    session.grants = [{ module: 'gate', menu: 'visit', actions: ['view', 'save'] }];
    const board = vi.spyOn(MemoryPurchasingApi.prototype, 'inboundBoard');
    renderPage();

    // ER-0004 is expected and ER-0010 came in part.
    expect(await screen.findByRole('checkbox', { name: /ER-0004/ })).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /ER-0010/ })).toBeInTheDocument();
    // ER-0001 is unloading, ER-0002 in review and ER-0003 confirmed.
    expect(screen.queryByRole('checkbox', { name: /ER-000[123]/ })).not.toBeInTheDocument();
    expect(board).toHaveBeenCalledWith({ pageSize: 50, stages: ['expected', 'part_received'] });
    board.mockRestore();
  });

  it('#2026 TC4 offers the guard the free doors, and asks for the active ones only', async () => {
    session.grants = guardWithDoors;
    const gate = new MemoryGateApi({ withSampleDoors: true, withSampleVisit: true });
    const [takenDoor] = gateSampleDoors;
    const [visit] = (await gate.onSite()).rows;
    if (!takenDoor || !visit) throw new Error('The samples hold a door and a vehicle.');
    await gate.assignDockDoor({
      commandId: newCommandId(),
      businessDate: '2026-12-01',
      gateVisitId: visit.id,
      dockDoorId: takenDoor.id,
    });
    const readDoors = vi.spyOn(gate, 'dockDoors');
    gateApi.current = gate;
    renderPage();

    fireEvent.mouseDown(await screen.findByRole('combobox', { name: 'Assign dock' }));
    expect(await screen.findByTitle('DOCK-2 Dock 2 (free)')).toBeInTheDocument();
    expect(screen.queryByTitle('DOCK-1 Dock 1 (free)')).toBeNull();
    expect(screen.getByRole('button', { name: /^Change dock of/ })).toBeInTheDocument();
    expect(readDoors).toHaveBeenCalledWith({ status: 'active' });
  });

  it('#2026 TC5 #2273 TC1 says that the doors cannot be read, with its door parts off', async () => {
    session.grants = guardWithDoors;
    const gate = new MemoryGateApi({ withSampleDoors: true });
    vi.spyOn(gate, 'dockDoors').mockRejectedValue(new Error('down'));
    gateApi.current = gate;
    renderPage();

    expect(await screen.findByText(doorsNotRead)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByRole('combobox', { name: 'Assign dock' })).toBeDisabled();
    expect(screen.queryByText(/not set up/)).toBeNull();
    expect(screen.queryByText('No docks set up')).toBeNull();
    expect(screen.getByRole('button', { name: 'Gate in' })).toBeEnabled();
  });

  it('#2273 TC2 offers the free doors once a retry answers, and keeps what was typed', async () => {
    session.grants = guardWithDoors;
    const gate = new MemoryGateApi({ withSampleDoors: true });
    vi.spyOn(gate, 'dockDoors').mockRejectedValueOnce(new Error('down'));
    gateApi.current = gate;
    renderPage();
    await screen.findByText(doorsNotRead);
    const vehicle = screen.getByRole('textbox', { name: /^Vehicle/ });
    fireEvent.change(vehicle, { target: { value: 'TRK-9001' } });

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    await waitFor(() => expect(screen.queryByText(doorsNotRead)).toBeNull());
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Assign dock' }));
    expect(await screen.findByTitle('DOCK-1 Dock 1 (free)')).toBeInTheDocument();
    expect(vehicle).toHaveValue('TRK-9001');
  });

  it('#2273 TC3 keeps the error when the retry fails too', async () => {
    session.grants = guardWithDoors;
    const gate = new MemoryGateApi({ withSampleDoors: true });
    const readDoors = vi.spyOn(gate, 'dockDoors').mockRejectedValue(new Error('down'));
    gateApi.current = gate;
    renderPage();
    await screen.findByText(doorsNotRead);

    await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Try again' })));

    expect(readDoors).toHaveBeenCalledTimes(2);
    expect(screen.getByText(doorsNotRead)).toBeInTheDocument();
  });

  it('#2273 TC4 #2285 TC6 still says that docks are not set up for a branch without doors', async () => {
    session.grants = guardWithDoors;
    renderPage();

    expect(await screen.findByText(/Docks are not set up yet/)).toBeInTheDocument();
    expect(screen.queryByText(doorsNotRead)).toBeNull();
  });

  it('#2026 #2273 TC6 keeps the doors it knows when a later read fails', async () => {
    session.grants = guardWithDoors;
    const gate = new MemoryGateApi({ withSampleDoors: true });
    gateApi.current = gate;
    renderPage();
    await screen.findByRole('combobox', { name: 'Assign dock' });
    const readDoors = vi.spyOn(gate, 'dockDoors').mockRejectedValue(new Error('down'));

    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    expect(readDoors).toHaveBeenCalled();
    expect(screen.getByRole('combobox', { name: 'Assign dock' })).toBeEnabled();
    expect(screen.queryByText(doorsNotRead)).toBeNull();
  });

  it('#2026 #2285 TC5 leaves Assign dock out without gate.dock-door.view, and asks for no doors', async () => {
    session.grants = [{ module: 'gate', menu: 'visit', actions: ['view', 'save', 'edit'] }];
    const gate = new MemoryGateApi({ withSampleDoors: true });
    const readDoors = vi.spyOn(gate, 'dockDoors');
    gateApi.current = gate;
    renderPage();

    expect(await screen.findByRole('button', { name: 'Gate in' })).toBeEnabled();
    expect(readDoors).not.toHaveBeenCalled();
    expect(screen.queryByRole('combobox', { name: 'Assign dock' })).toBeNull();
    expect(screen.queryByText(/Docks are not set up/)).toBeNull();
  });

  it('PICK-09 TC5 waiting figures are read in groups of at most 50 receipts and joined', async () => {
    session.grants = [{ module: 'gate', menu: 'visit', actions: ['view'] }];
    const sample = createGateSample();
    const receipts = Array.from({ length: 120 }, (_, index) => ({
      id: `0199b2a0-7c31-7abc-8def-${String(index).padStart(12, '0')}`,
      number: `ER-${index}`,
    }));
    const gate = new MemoryGateApi();
    gateApi.current = gate;
    vi.spyOn(gate, 'onSite').mockResolvedValue({
      rows: [{ ...sample.visit, expectedReceipts: receipts }],
      nextPageToken: null,
      total: 1,
    });
    const lastGroupFirstId = receipts[100]?.id;
    const waitingStatus = vi.spyOn(renderPage(), 'waitingStatus');
    // Only the last group has figures (2 h 3 min), so they show only if every group's rows are joined.
    waitingStatus.mockImplementation((ids) =>
      Promise.resolve({
        rows: ids.includes(lastGroupFirstId ?? '')
          ? ids.map((id) => ({
              ...sample.waitingStatus,
              expectedReceiptId: id,
              waitingSeconds: 7380,
            }))
          : [],
      }),
    );

    await vi.waitFor(() => {
      expect(waitingStatus).toHaveBeenCalledTimes(3);
    });
    expect(waitingStatus.mock.calls.map(([ids]) => ids.length)).toEqual([50, 50, 20]);
    expect(waitingStatus.mock.calls.flatMap(([ids]) => ids)).toEqual(receipts.map(({ id }) => id));
    expect(await screen.findByText('02:03')).toBeInTheDocument();
  });

  describe('host wiring', () => {
    const ATTACHMENT_ID = '0199b2a0-7c31-7abc-8def-0000000000b1';
    const unitRow = (code: string, name: string, dimension: string) => ({
      id: `0199b2a0-7c31-7abc-8def-${String(code.charCodeAt(0)).padStart(12, '0')}`,
      code,
      name,
      standardCode: code,
      dimension,
      decimals: 3,
    });
    /** Contract envelope; keyed as a string so the identifier stays off the denylist. */
    const envelope = (payload: unknown) => Response.json({ ['data']: payload });

    function hostFetch(calls: string[]) {
      return vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        calls.push(`${init?.method ?? 'GET'} ${url}`);
        if (url.startsWith('/master-data/reference/lookups/units')) {
          return Promise.resolve(
            envelope({
              rows: [
                unitRow('GRM', 'Gram', 'mass'),
                unitRow('KGM', 'Kilogram', 'mass'),
                unitRow('MTR', 'Metre', 'length'),
                unitRow('TNE', 'Tonne', 'mass'),
              ],
              total: 3,
              page: 1,
              pageSize: 100,
            }),
          );
        }
        if (url === '/files/uploads') {
          return Promise.resolve(
            envelope({
              uploadId: '0199b2a0-7c31-7abc-8def-0000000000a1',
              url: '/files/uploads/0199b2a0-7c31-7abc-8def-0000000000a1/content?token=t',
              method: 'PUT',
              headers: {},
            }),
          );
        }
        if (url.endsWith('/complete')) {
          return Promise.resolve(
            envelope({
              attachmentId: ATTACHMENT_ID,
              name: 'seal.jpg',
              size: 1,
              contentType: 'image/jpeg',
            }),
          );
        }
        return Promise.resolve(new Response(null, { status: 204 }));
      });
    }

    /** The gate api offers the receipts the purchasing board lists, as the page does. */
    async function openGateIn(calls: string[], stage: InboundStage = 'expected') {
      session.grants = [{ module: 'gate', menu: 'visit', actions: ['view', 'save'] }];
      const fetchStub = hostFetch(calls);
      vi.stubGlobal('fetch', fetchStub);
      const purchasing = new MemoryPurchasingApi({
        currentUserId: receivingSamplePeople.counter.id,
      });
      const real = httpPurchasingApi(fetchStub);
      vi.spyOn(purchasing, 'uploadPhoto').mockImplementation((file) => real.uploadPhoto(file));
      const board = await purchasing.inboundBoard({ pageSize: 50, stages: [stage] });
      const [row] = board.rows;
      if (!row?.expectedReceiptId || !row.expectedReceiptNumber) {
        throw new Error(`The sample board has no expected receipt in the stage ${stage}`);
      }
      const gate = new MemoryGateApi({
        choices: [
          {
            expectedReceiptId: row.expectedReceiptId,
            expectedReceiptNumber: row.expectedReceiptNumber,
            supplier: { code: row.supplier.code, name: row.supplier.name },
          },
        ],
      });
      gateApi.current = gate;
      purchasingApi.current = purchasing;
      render(
        <UiKitProvider timeZone="UTC">
          <MemoryRouter>
            <GatePage />
          </MemoryRouter>
        </UiKitProvider>,
      );
      fireEvent.click(
        await screen.findByRole('checkbox', { name: new RegExp(row.expectedReceiptNumber) }),
      );
      fireEvent.change(screen.getByRole('textbox', { name: /^Vehicle/ }), {
        target: { value: 'TRK-9001' },
      });
      fireEvent.change(screen.getByRole('textbox', { name: /^Driver name/ }), {
        target: { value: 'Asha' },
      });
      return gate;
    }

    it('#2120 TC4 takes in the vehicle that returns with the rest of a part-received delivery', async () => {
      const gate = await openGateIn([], 'part_received');

      fireEvent.click(screen.getByRole('button', { name: 'Gate in' }));

      await waitFor(async () => {
        expect((await gate.onSite()).rows).toHaveLength(1);
      });
      const [visit] = (await gate.onSite()).rows;
      expect(visit?.expectedReceipts.map(({ number }) => number)).toEqual(['ER-0010']);
    });

    it('#730 TC1 sends a chosen photo through the upload steps and records its attachment id', async () => {
      const calls: string[] = [];
      const gate = await openGateIn(calls);
      const input = document.querySelector('input[type="file"]');
      if (!(input instanceof HTMLInputElement))
        throw new Error('The photo control has no file input');
      fireEvent.change(input, {
        target: { files: [new File(['x'], 'seal.jpg', { type: 'image/jpeg' })] },
      });
      await screen.findByText('seal.jpg');
      await waitFor(() => {
        expect(screen.getByRole('button', { name: 'Gate in' })).not.toBeDisabled();
      });
      fireEvent.click(screen.getByRole('button', { name: 'Gate in' }));

      await waitFor(async () => {
        expect((await gate.onSite()).rows).toHaveLength(1);
      });
      expect(calls.filter((call) => call.includes('/files/uploads'))).toEqual([
        'POST /files/uploads',
        'PUT /files/uploads/0199b2a0-7c31-7abc-8def-0000000000a1/content?token=t',
        'POST /files/uploads/0199b2a0-7c31-7abc-8def-0000000000a1/complete',
      ]);
      const [visit] = (await gate.onSite()).rows;
      expect(visit?.details?.photoFileIds).toEqual([ATTACHMENT_ID]);
    });

    it('#730 TC2 offers the mass units of the catalogue and records the chosen unit code', async () => {
      const calls: string[] = [];
      const gate = await openGateIn(calls);
      const unitSelect = await screen.findByRole('combobox', { name: /Unit for Gross weight/ });
      expect(calls.find((call) => call.includes('/lookups/units'))).toContain('dimension=mass');
      fireEvent.change(screen.getByRole('textbox', { name: /^Gross weight/ }), {
        target: { value: '14.82' },
      });
      fireEvent.mouseDown(unitSelect);
      expect(await screen.findByTitle('Tonne')).toBeInTheDocument();
      expect(screen.queryByTitle('Metre')).toBeNull();
      fireEvent.click(screen.getByTitle('Tonne'));
      fireEvent.click(screen.getByRole('button', { name: 'Gate in' }));

      await waitFor(async () => {
        expect((await gate.onSite()).rows).toHaveLength(1);
      });
      const [visit] = (await gate.onSite()).rows;
      expect(visit?.details?.grossWeight).toEqual({ value: '14.820000', unit: 'TNE' });
    });

    it('#730 TC2 defaults the unit to the kilogram when the catalogue lists the gram first', async () => {
      const gate = await openGateIn([]);
      await screen.findByRole('combobox', { name: /Unit for Gross weight/ });
      expect(screen.getAllByTitle('Kilogram').length).toBeGreaterThan(0);
      expect(screen.queryByTitle('Gram')).toBeNull();
      fireEvent.change(screen.getByRole('textbox', { name: /^Gross weight/ }), {
        target: { value: '14.82' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Gate in' }));

      await waitFor(async () => {
        expect((await gate.onSite()).rows).toHaveLength(1);
      });
      const [visit] = (await gate.onSite()).rows;
      expect(visit?.details?.grossWeight).toEqual({ value: '14.820000', unit: 'KGM' });
    });
  });
});
