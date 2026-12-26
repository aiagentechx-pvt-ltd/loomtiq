// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import axe from 'axe-core';
import { gateStopErrors } from '@loomtiq/contracts';
import {
  chooseReason,
  findHeldRow,
  gateClock,
  renderGateStops,
  typeInto,
} from './gate-screen-fixture';
import { heldReceiptChoice } from './gate-sample';
import { MemoryGateApi } from './memory-gate-api';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

function press(name: string) {
  fireEvent.click(screen.getByRole('button', { name }));
}

async function fillStop(vehicleRef = 'TRK-9001') {
  typeInto(/^Vehicle/, vehicleRef);
  typeInto(/^Driver name/, 'Asha');
  await chooseReason('Papers missing');
}

describe('hold vehicle card', () => {
  it('#2011 TC1 holds a vehicle nobody expects and lists it with 0 min', async () => {
    const api = new MemoryGateApi({ now: gateClock });
    renderGateStops({ api });
    await fillStop();
    press('Hold vehicle');

    const row = await findHeldRow('TRK-9001');
    expect(within(row).getByText('0 min')).not.toBeNull();
    expect(within(row).getByText('Papers missing')).not.toBeNull();
    expect(screen.getByText('TRK-9001 is held at the gate.')).not.toBeNull();
    expect((await api.stops()).total).toBe(1);
    expect(screen.getByRole<HTMLInputElement>('textbox', { name: /^Vehicle/ }).value).toBe('');
  });

  it('#2011 TC1 turns a vehicle away at once, and it is never in the held list', async () => {
    const api = new MemoryGateApi({ now: gateClock });
    renderGateStops({ api });
    await fillStop();
    press('Reject vehicle');

    expect(await screen.findByText('TRK-9001 was turned away.')).not.toBeNull();
    expect((await api.stops()).total).toBe(0);
    expect((await api.stops({ status: 'turned_away' })).total).toBe(1);
  });

  it('#2011 TC2 asks for the note that the reason needs and sends nothing', async () => {
    const api = new MemoryGateApi();
    const holdVehicle = vi.spyOn(api, 'holdVehicle');
    renderGateStops({ api });
    typeInto(/^Vehicle/, 'TRK-9001');
    typeInto(/^Driver name/, 'Asha');
    await chooseReason('Other');
    press('Hold vehicle');

    expect(await screen.findByText(gateStopErrors.stopNoteRequired.message)).not.toBeNull();
    expect(screen.getByRole('textbox', { name: /^Note/ }).getAttribute('aria-required')).toBe(
      'true',
    );
    expect(holdVehicle).not.toHaveBeenCalled();
  });

  it('#2011 TC2 asks for a reason when none is chosen', () => {
    const api = new MemoryGateApi();
    const holdVehicle = vi.spyOn(api, 'holdVehicle');
    renderGateStops({ api });
    typeInto(/^Vehicle/, 'TRK-9001');
    typeInto(/^Driver name/, 'Asha');
    press('Hold vehicle');

    expect(screen.getByText('Choose a reason.')).not.toBeNull();
    expect(holdVehicle).not.toHaveBeenCalled();
  });

  it('#2011 TC3 sends the same command again after a lost answer, so one stop exists', async () => {
    const api = new MemoryGateApi();
    const hold = api.holdVehicle.bind(api);
    const holdVehicle = vi.spyOn(api, 'holdVehicle').mockImplementationOnce(async (command) => {
      await hold(command);
      throw new TypeError('Failed to fetch');
    });
    renderGateStops({ api });
    await fillStop();
    press('Hold vehicle');

    const reject = screen.getByRole<HTMLButtonElement>('button', { name: 'Reject vehicle' });
    await waitFor(() => expect(screen.getByRole('alert')).not.toBeNull());
    expect(reject.disabled).toBe(true);
    press('Hold vehicle');

    await screen.findByText('TRK-9001 is held at the gate.');
    const [first, second] = holdVehicle.mock.calls;
    expect(second).toEqual(first);
    expect((await api.stops()).total).toBe(1);
    expect(reject.disabled).toBe(false);
  });

  it('#2011 TC3 offers a rejection with a lost answer after a reload, and sends it as a rejection', async () => {
    const api = new MemoryGateApi();
    const holdVehicle = vi.spyOn(api, 'holdVehicle');
    const turnVehicleAway = vi
      .spyOn(api, 'turnVehicleAway')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderGateStops({ api });
    await fillStop();
    press('Reject vehicle');
    await screen.findByRole('alert');
    cleanup();

    renderGateStops({ api });
    fireEvent.click(await screen.findByRole('button', { name: 'Send it again' }));

    await screen.findByText('TRK-9001 was turned away.');
    const [first, second] = turnVehicleAway.mock.calls;
    expect(second).toEqual(first);
    expect(holdVehicle).not.toHaveBeenCalled();
  });

  it('#2011 TC4 without the turn-away right shows Hold vehicle and neither Reject nor Turn away', async () => {
    renderGateStops({ api: new MemoryGateApi({ withSampleStop: true }), canTurnAway: false });
    await findHeldRow('TRK-5120');

    expect(screen.getByRole('button', { name: 'Hold vehicle' })).not.toBeNull();
    expect(screen.queryByRole('button', { name: /Reject vehicle|Turn away/ })).toBeNull();
  });

  it('#2011 TC4 without the hold right shows no Hold vehicle action', () => {
    renderGateStops({ api: new MemoryGateApi(), canHold: false });

    expect(screen.getByRole('button', { name: 'Reject vehicle' })).not.toBeNull();
    expect(screen.queryByRole('button', { name: 'Hold vehicle' })).toBeNull();
  });

  it('#2011 TC6 says which receipt is already held, and on which vehicle', async () => {
    renderGateStops({ api: new MemoryGateApi({ withSampleStop: true }) });
    await findHeldRow('TRK-5120');
    await fillStop();
    fireEvent.click(
      screen.getByRole('checkbox', { name: new RegExp(heldReceiptChoice.expectedReceiptNumber) }),
    );
    press('Hold vehicle');

    expect(
      await screen.findByText(
        'Expected receipt ER-7702 is already on TRK-5120, which is held at the gate.',
      ),
    ).not.toBeNull();
  });

  it('#2011 TC6 names the only receipt sent when the person may not see the held vehicles', async () => {
    renderGateStops({ api: new MemoryGateApi({ withSampleStop: true }), canViewStops: false });
    await fillStop();
    const receipt = screen.getByRole('checkbox', {
      name: new RegExp(heldReceiptChoice.expectedReceiptNumber),
    });
    fireEvent.click(receipt);
    press('Hold vehicle');
    const words = 'Expected receipt ER-7702 is already on a vehicle that is held at the gate.';
    await screen.findByText(words);
    fireEvent.click(receipt);

    expect(screen.getByText(words)).not.toBeNull();
  });

  it('#2011 TC9 without stop reasons is off with its reason, and the rest works', async () => {
    renderGateStops({
      api: new MemoryGateApi({ withSampleVisit: true }),
      stopReasons: undefined,
      canRecordGateIn: true,
    });

    expect(await screen.findByRole('button', { name: 'TRK-4471' })).not.toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Hold vehicle' }).disabled).toBe(
      true,
    );
    expect(
      screen.getByText(
        'No stop reasons are available, so a vehicle cannot be held or rejected here.',
      ),
    ).not.toBeNull();
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Gate in' }).disabled).toBe(false);
  });

  it.each(['light', 'dark'] as const)('#2011 TC10 has no axe violations in %s', async (scheme) => {
    const container = renderGateStops(
      { api: new MemoryGateApi({ withSampleStop: true, withSampleVisit: true }) },
      scheme,
    );
    await findHeldRow('TRK-5120');
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
