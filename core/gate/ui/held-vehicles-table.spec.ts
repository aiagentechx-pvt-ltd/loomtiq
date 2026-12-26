// @vitest-environment jsdom
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { gateStopErrors, type GateVisit } from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import {
  chooseReason,
  findHeldRow,
  gateClock,
  renderGateStops,
  typeInto,
} from './gate-screen-fixture';
import { createGateSample, gateSampleIds } from './gate-sample';
import { MemoryGateApi } from './memory-gate-api';
import { WAITING_REFRESH_MS } from './use-refresh-while-visible';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const turnAwaySample = 'Turn away TRK-5120';

async function openTurnAway(): Promise<HTMLElement> {
  const row = await findHeldRow('TRK-5120');
  fireEvent.click(within(row).getByRole('button', { name: turnAwaySample }));
  return screen.findByRole('dialog', { name: turnAwaySample });
}

function confirm(dialog: HTMLElement) {
  // The busy icon of an earlier press fades out, and is part of the name until then.
  fireEvent.click(within(dialog).getByRole('button', { name: /Turn away$/ }));
}

describe('held vehicles', () => {
  it('#2011 TC5 shows a stop of 70 minutes as 1 h 10 min', async () => {
    const seventyMinutesLater = () => new Date('2026-12-01T08:28:00.000Z');
    renderGateStops({
      api: new MemoryGateApi({ withSampleStop: true, now: seventyMinutesLater }),
    });

    const row = await findHeldRow('TRK-5120');
    expect(row.textContent).toContain('1 h 10 min');
    expect(row.textContent).toContain('ER-7702');
  });

  it('#2011 TC7 turns a held vehicle away with a reason, and it leaves the list', async () => {
    const api = new MemoryGateApi({ withSampleStop: true, now: gateClock });
    renderGateStops({ api });
    const dialog = await openTurnAway();
    await chooseReason('Papers missing', dialog);
    confirm(dialog);

    expect(await screen.findByText('No vehicle is held')).not.toBeNull();
    expect((await api.stop(gateSampleIds.stop))?.status).toBe('turned_away');
  });

  it('#2011 TC7 asks for a reason before it turns a held vehicle away', async () => {
    const api = new MemoryGateApi({ withSampleStop: true });
    const turnHeldVehicleAway = vi.spyOn(api, 'turnHeldVehicleAway');
    renderGateStops({ api });
    const dialog = await openTurnAway();
    confirm(dialog);

    expect(within(dialog).getByText('Choose a reason.')).not.toBeNull();
    expect(turnHeldVehicleAway).not.toHaveBeenCalled();
  });

  it('#2011 TC7 shows a note that is too long under its field', async () => {
    renderGateStops({ api: new MemoryGateApi({ withSampleStop: true }) });
    const dialog = await openTurnAway();
    await chooseReason('Papers missing', dialog);
    typeInto(/^Note/, 'x'.repeat(501), dialog);
    confirm(dialog);

    expect(
      within(dialog).getByRole('textbox', { name: /^Note/ }).getAttribute('aria-invalid'),
    ).toBe('true');
  });

  it('#2011 TC7 sends the same turn away again after a lost answer', async () => {
    const api = new MemoryGateApi({ withSampleStop: true });
    const turnHeldVehicleAway = vi
      .spyOn(api, 'turnHeldVehicleAway')
      .mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderGateStops({ api });
    const dialog = await openTurnAway();
    await chooseReason('Papers missing', dialog);
    confirm(dialog);
    await within(dialog).findByRole('alert');
    confirm(dialog);

    await screen.findByText('No vehicle is held');
    const [first, second] = turnHeldVehicleAway.mock.calls;
    expect(second).toEqual(first);
  });

  it('#2011 TC7 says that another person decided the stop first', async () => {
    const api = new MemoryGateApi({ withSampleStop: true });
    renderGateStops({ api });
    const dialog = await openTurnAway();
    await chooseReason('Papers missing', dialog);
    await api.turnHeldVehicleAway({
      commandId: newCommandId(),
      businessDate: '2026-12-01',
      gateStopId: gateSampleIds.stop,
      reasonCode: 'papers_missing',
    });
    confirm(dialog);

    expect(await within(dialog).findByText(gateStopErrors.gateStopNotHeld.message)).not.toBeNull();
  });

  it('#2011 TC8 shows on an on-site row how long the vehicle was held', async () => {
    const { visit } = createGateSample();
    const letIn: GateVisit = {
      ...visit,
      stop: {
        id: gateSampleIds.stop,
        reasonCode: 'papers_missing',
        stoppedAt: '2026-12-01T06:18:00.000Z',
        heldSeconds: 2520,
      },
    };
    const api = new MemoryGateApi();
    vi.spyOn(api, 'onSite').mockResolvedValue({ rows: [letIn], nextPageToken: null, total: 1 });
    renderGateStops({ api });

    const row = (await screen.findByRole('button', { name: visit.vehicleRef })).closest('tr');
    expect(row?.textContent).toContain('Held 42 min');
  });

  it('#2011 TC10 names the vehicle on its action and gives it the keyboard focus', async () => {
    renderGateStops({ api: new MemoryGateApi({ withSampleStop: true }) });
    const action = within(await findHeldRow('TRK-5120')).getByRole('button', {
      name: turnAwaySample,
    });
    action.focus();
    expect(document.activeElement).toBe(action);
  });

  it('#2011 reads the held list again on the interval, and keeps it when that read fails', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = new MemoryGateApi({ withSampleStop: true });
    const stops = vi.spyOn(api, 'stops');
    renderGateStops({ api });
    await findHeldRow('TRK-5120');
    stops.mockRejectedValueOnce(new Error('offline'));
    await act(() => vi.advanceTimersByTimeAsync(WAITING_REFRESH_MS));

    expect(stops).toHaveBeenCalledTimes(2);
    expect(await findHeldRow('TRK-5120')).not.toBeNull();
  });

  it('#2011 offers to try again when the list cannot be read', async () => {
    const api = new MemoryGateApi({ withSampleStop: true });
    vi.spyOn(api, 'stops').mockRejectedValueOnce(new Error('offline'));
    renderGateStops({ api });
    await screen.findByText('The vehicles held at the gate could not be loaded.');
    fireEvent.click(screen.getByRole('button', { name: /retry|try again/i }));

    expect(await findHeldRow('TRK-5120')).not.toBeNull();
  });

  it('#2011 asks for no stops when the person may not see them', async () => {
    const api = new MemoryGateApi({ withSampleStop: true });
    const stops = vi.spyOn(api, 'stops');
    renderGateStops({ api, canViewStops: false });
    await waitFor(() => expect(screen.getByText('No vehicles on site')).not.toBeNull());

    expect(screen.queryByRole('heading', { name: 'Held at the gate' })).toBeNull();
    expect(stops).not.toHaveBeenCalled();
  });
});
