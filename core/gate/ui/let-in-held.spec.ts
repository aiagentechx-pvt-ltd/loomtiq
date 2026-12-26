// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import {
  gateStopErrors,
  type GateStop,
  type GateStops,
  type GateStopSummary,
} from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import { findHeldRow, gateClock, renderGateStops, typeInto } from './gate-screen-fixture';
import {
  createGateSample,
  createHeldStopSample,
  gateSampleIds,
  heldReceiptChoice,
} from './gate-sample';
import { MemoryGateApi } from './memory-gate-api';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const { choice } = createGateSample();
const letInSample = 'Let in TRK-5120';

/** The gate-in card comes before the card that rejects a vehicle, which has the same fields. */
function gateInControl(role: 'checkbox' | 'textbox', name: RegExp): HTMLInputElement {
  const control = screen.getAllByRole<HTMLInputElement>(role, { name })[0];
  if (!control) throw new Error(`No ${role} named ${String(name)}`);
  return control;
}

const receiptBox = (number: string) => gateInControl('checkbox', new RegExp(number));
const gateInField = (name: RegExp) => gateInControl('textbox', name);

function typeIntoGateIn(name: RegExp, value: string) {
  fireEvent.change(gateInField(name), { target: { value } });
}

const gateInButton = () => screen.getByRole('button', { name: /Gate in$/ });

/** Opens the gate screen of a supervisor and presses Let in on the sample stop. */
async function startLetIn(api: MemoryGateApi) {
  renderGateStops({ api, canRecordGateIn: true, canHold: false, canTurnAway: true });
  const row = await findHeldRow('TRK-5120');
  fireEvent.click(within(row).getByRole('button', { name: letInSample }));
  await screen.findByText('Letting in TRK-5120. Held for: Papers missing');
}

function apiListing(stop: GateStop): MemoryGateApi {
  const api = new MemoryGateApi();
  const held: GateStops = { rows: [stop], nextPageToken: null, total: 1 };
  vi.spyOn(api, 'stops').mockResolvedValue(held);
  return api;
}

describe('let in a held vehicle', () => {
  it('#2012 TC1 fills the gate-in form from the stop and sends nothing yet', async () => {
    const sample = createHeldStopSample();
    const api = apiListing({
      ...sample,
      expectedReceipts: [
        ...sample.expectedReceipts,
        { id: choice.expectedReceiptId, number: choice.expectedReceiptNumber },
      ],
    });
    const recordGateIn = vi.spyOn(api, 'recordGateIn');
    await startLetIn(api);

    expect(receiptBox('ER-7701').checked).toBe(true);
    expect(receiptBox('ER-7702').checked).toBe(true);
    expect(gateInField(/^Vehicle/).value).toBe('TRK-5120');
    expect(recordGateIn).not.toHaveBeenCalled();
  });

  it('#2012 TC2 TC3 names the stop, the receipts as corrected and the note', async () => {
    const api = new MemoryGateApi({ withSampleStop: true, now: gateClock });
    const recordGateIn = vi.spyOn(api, 'recordGateIn');
    await startLetIn(api);
    fireEvent.click(receiptBox('ER-7702'));
    fireEvent.click(receiptBox('ER-7701'));
    typeInto(/^Note for the let-in/, 'Papers came by courier');
    fireEvent.click(gateInButton());

    expect(await screen.findByText('Held 42 min')).not.toBeNull();
    expect(await screen.findByText('No vehicle is held')).not.toBeNull();
    expect(recordGateIn).toHaveBeenCalledWith(
      expect.objectContaining({
        gateStopId: gateSampleIds.stop,
        expectedReceiptIds: [choice.expectedReceiptId],
        letInNote: 'Papers came by courier',
      }),
    );
    expect(screen.queryByText(/^Letting in/)).toBeNull();
  });

  it('#2012 TC4 says that somebody decided already, and reads the held list again', async () => {
    const api = new MemoryGateApi({ withSampleStop: true });
    await startLetIn(api);
    await api.turnHeldVehicleAway({
      commandId: newCommandId(),
      businessDate: '2026-12-01',
      gateStopId: gateSampleIds.stop,
      reasonCode: 'papers_missing',
    });
    fireEvent.click(gateInButton());

    expect(await screen.findByText(gateStopErrors.gateStopNotHeld.message)).not.toBeNull();
    expect(await screen.findByText('No vehicle is held')).not.toBeNull();
  });

  it.each([{ canTurnAway: false }, { canRecordGateIn: false }])(
    '#2012 TC5 shows no Let in with %o',
    async (missingRight) => {
      renderGateStops({
        api: new MemoryGateApi({ withSampleStop: true }),
        canRecordGateIn: true,
        ...missingRight,
      });
      await findHeldRow('TRK-5120');

      expect(screen.queryByRole('button', { name: letInSample })).toBeNull();
    },
  );

  it('#2012 TC6 sends the same gate-in again after a lost answer, so one visit exists', async () => {
    const api = new MemoryGateApi({ withSampleStop: true });
    const record = api.recordGateIn.bind(api);
    const recordGateIn = vi.spyOn(api, 'recordGateIn').mockImplementationOnce(async (command) => {
      await record(command);
      throw new TypeError('Failed to fetch');
    });
    await startLetIn(api);
    fireEvent.click(gateInButton());
    await screen.findByRole('alert');
    fireEvent.click(gateInButton());

    await screen.findByRole('button', { name: 'TRK-5120' });
    const [first, second] = recordGateIn.mock.calls;
    expect(second).toEqual(first);
    expect((await api.onSite()).total).toBe(1);
  });

  it('#2012 TC6 keeps Let in off while another gate-in has no known result', async () => {
    const api = new MemoryGateApi({ withSampleStop: true });
    vi.spyOn(api, 'recordGateIn').mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderGateStops({ api, canRecordGateIn: true });
    const letIn = () => screen.getByRole<HTMLButtonElement>('button', { name: letInSample });
    await findHeldRow('TRK-5120');
    fireEvent.click(receiptBox('ER-7701'));
    typeIntoGateIn(/^Vehicle/, 'TRK-9001');
    typeIntoGateIn(/^Driver name/, 'Asha');
    fireEvent.click(gateInButton());
    await screen.findByRole('alert');
    expect(letIn().disabled).toBe(true);
    fireEvent.click(gateInButton());

    await screen.findByRole('button', { name: 'TRK-9001' });
    expect(letIn().disabled).toBe(false);
  });

  it('#2012 names the receipt of the other held vehicle when it refuses a let-in', async () => {
    const api = new MemoryGateApi({ withSampleStop: true });
    await api.holdVehicle({
      commandId: newCommandId(),
      businessDate: '2026-12-01',
      vehicleRef: 'TRK-6000',
      driverName: 'Asha',
      expectedReceiptIds: [choice.expectedReceiptId],
      reasonCode: 'papers_missing',
      photoFileIds: [],
    });
    await startLetIn(api);
    fireEvent.click(receiptBox('ER-7701'));
    fireEvent.click(gateInButton());

    expect(
      await screen.findByText(
        'Expected receipt ER-7701 is already on TRK-6000, which is held at the gate.',
      ),
    ).not.toBeNull();
  });

  it('#2012 TC7 names no stop in a plain gate-in, also after a let-in was dropped', async () => {
    const api = new MemoryGateApi({ withSampleStop: true });
    const recordGateIn = vi.spyOn(api, 'recordGateIn');
    await startLetIn(api);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel the let-in' }));
    fireEvent.click(receiptBox('ER-7701'));
    typeIntoGateIn(/^Vehicle/, 'TRK-9001');
    typeIntoGateIn(/^Driver name/, 'Asha');
    fireEvent.click(gateInButton());

    await screen.findByRole('button', { name: 'TRK-9001' });
    const command = recordGateIn.mock.calls[0]?.[0];
    expect(command).not.toHaveProperty('gateStopId');
    expect(command).not.toHaveProperty('letInNote');
  });

  it('#2012 TC8 asks for a receipt when the stop has none, and sends nothing', async () => {
    const api = apiListing({ ...createHeldStopSample(), expectedReceipts: [] });
    const recordGateIn = vi.spyOn(api, 'recordGateIn');
    await startLetIn(api);
    fireEvent.click(gateInButton());

    expect(screen.getByText('Pick at least one expected receipt.')).not.toBeNull();
    expect(recordGateIn).not.toHaveBeenCalled();
  });

  it('#2012 TC9 shows the newest stop beside its receipt only', () => {
    const newestStop: GateStopSummary = {
      gateStopId: gateSampleIds.stop,
      status: 'turned_away',
      reasonCode: 'seal_broken',
      reasonLabel: 'Seal broken',
      stoppedAt: '2026-12-01T09:00:00.000Z',
      decidedAt: '2026-12-01T09:40:00.000Z',
    };
    renderGateStops({
      api: new MemoryGateApi(),
      canRecordGateIn: true,
      canHold: false,
      canTurnAway: false,
      expectedReceiptChoices: [{ ...choice, newestStop }, heldReceiptChoice],
    });

    const describedBy = receiptBox('ER-7701').getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(describedBy)?.textContent).toBe(
      'Turned away 1 Dec 2026, 09:40: Seal broken',
    );
    expect(receiptBox('ER-7702').hasAttribute('aria-describedby')).toBe(false);
  });

  it.each(['light', 'dark'] as const)('#2012 TC10 has no axe violations in %s', async (scheme) => {
    const container = renderGateStops(
      { api: new MemoryGateApi({ withSampleStop: true }), canRecordGateIn: true },
      scheme,
    );
    fireEvent.click(await screen.findByRole('button', { name: letInSample }));
    await waitFor(() => expect(screen.getByText(/^Letting in TRK-5120/)).not.toBeNull());
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
