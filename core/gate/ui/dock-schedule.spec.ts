// @vitest-environment jsdom
import { createElement } from 'react';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import type { DockSchedule as Schedule } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { DockSchedule, type DockScheduleProps } from './dock-schedule';
import { barPosition } from './dock-schedule-bars';
import { gateSampleIds, gateSampleScheduleDate } from './gate-sample';
import { MemoryGateApi } from './memory-gate-api';
import { WAITING_REFRESH_MS } from './use-refresh-while-visible';

const { bookedSlot, dockDoor, expectedReceipt } = gateSampleIds;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The sample schedule at 10:00: a vehicle on door 1, a slot on door 2 and a late one on door 3. */
function scheduleApi(): MemoryGateApi {
  return new MemoryGateApi({
    withSampleSchedule: true,
    now: () => new Date(`${gateSampleScheduleDate}T10:00:00.000Z`),
  });
}

function scheduleElement(
  props: Partial<DockScheduleProps> & Pick<DockScheduleProps, 'api'>,
  timeZone = 'UTC',
) {
  return createElement(UiKitProvider, {
    timeZone,
    children: createElement(DockSchedule, {
      slotDate: gateSampleScheduleDate,
      canBook: true,
      onBook: vi.fn(),
      onOpenSlot: vi.fn(),
      ...props,
    }),
  });
}

const doorBars = (door: string) => screen.findByRole('list', { name: door });

/** The sample answer with the slots of door 2 changed. */
async function answerWith(
  change: (slots: Schedule['doors'][number]['slots']) => Schedule['doors'][number]['slots'],
): Promise<Pick<DockScheduleProps['api'], 'dockSchedule'>> {
  const schedule = await scheduleApi().dockSchedule({ slotDate: gateSampleScheduleDate });
  return {
    dockSchedule: async () => ({
      ...schedule,
      doors: schedule.doors.map((door) =>
        door.dockDoor.code === 'DOCK-2' ? { ...door, slots: change(door.slots) } : door,
      ),
    }),
  };
}

describe('dock schedule', () => {
  it('#2035 TC1 shows what is on a door, what is booked and what is late', async () => {
    render(scheduleElement({ api: scheduleApi() }));

    expect((await doorBars('DOCK-1 Dock 1')).textContent).toContain('On the door · TRK-4471');
    expect((await doorBars('DOCK-2 Dock 2')).textContent).toContain('Booked · ER-7703');
    expect((await doorBars('DOCK-3 Dock 3')).textContent).toContain('Late 1 h · ER-7704');
  });

  it('#2035 TC2 says that a vehicle unloads when the page names one of its receipts', async () => {
    render(scheduleElement({ api: scheduleApi(), unloadingReceiptIds: [expectedReceipt] }));

    expect((await doorBars('DOCK-1 Dock 1')).textContent).toContain('Unloading · TRK-4471');
  });

  it('#2035 TC3 starts a 09:00 bar at the third hour and draws it one and a half hours long', () => {
    expect(barPosition({ startTime: '09:00', endTime: '10:30' }, 7)).toEqual({
      startMinute: 120,
      minutes: 90,
    });
  });

  it.each([
    {
      name: 'cuts a window that starts before the hours',
      window: ['06:00', '09:00'],
      at: [0, 120],
    },
    { name: 'cuts a window that ends after the hours', window: ['15:00', '18:00'], at: [480, 120] },
    { name: 'draws a short window an hour long', window: ['09:00', '09:00'], at: [120, 60] },
    { name: 'keeps a short window at the end inside', window: ['16:45', '17:00'], at: [540, 60] },
  ])('#2035 $name', ({ window: [startTime = '', endTime = ''], at: [startMinute, minutes] }) => {
    expect(barPosition({ startTime, endTime }, 7)).toEqual({ startMinute, minutes });
  });

  it('#2035 TC3 lays the bar out over its minutes', async () => {
    const api = await answerWith((slots) =>
      slots.map((entry) => ({
        ...entry,
        slot: { ...entry.slot, startTime: '09:00', endTime: '10:30' },
      })),
    );
    render(scheduleElement({ api }));
    const bar = within(await doorBars('DOCK-2 Dock 2')).getByRole('listitem');

    expect(bar.style.gridColumn).toBe('121 / span 90');
  });

  it('#2035 starts the bar of a vehicle that came yesterday at midnight of the branch', async () => {
    const schedule = await scheduleApi().dockSchedule({ slotDate: gateSampleScheduleDate });
    const [firstDoor] = schedule.doors;
    if (!firstDoor?.vehicleOnDoor) throw new Error('The sample has no vehicle on door 1.');
    // 23:30 on 30 November and 02:00 on 1 December in Dhaka.
    const vehicleOnDoor = { ...firstDoor.vehicleOnDoor, assignedAt: '2026-11-30T17:30:00.000Z' };
    const answer = {
      ...schedule,
      asOf: '2026-11-30T20:00:00.000Z',
      doors: [{ ...firstDoor, vehicleOnDoor }],
    };
    const api = { dockSchedule: async () => answer };
    render(scheduleElement({ api, firstHour: 0 }, 'Asia/Dhaka'));
    const bar = within(await doorBars('DOCK-1 Dock 1')).getByRole('listitem');

    expect(bar.style.gridColumn).toBe('1 / span 120');
    expect(bar.textContent).toContain('since 30 Nov 2026, 23:30');
    expect(screen.getByRole('heading', { name: 'Dock schedule — today' })).not.toBeNull();
  });

  it('#2035 TC4 lists a slot outside the ten hours after the grid', async () => {
    const api = await answerWith((slots) =>
      slots.map((entry) => ({
        ...entry,
        slot: { ...entry.slot, startTime: '18:00', endTime: '19:00' },
      })),
    );
    render(scheduleElement({ api }));

    const slot = await screen.findByRole('button', { name: /^DOCK-2 Dock 2: Booked.*18:00/ });
    const grid = screen.getByRole('group', { name: 'Doors by hour' });
    expect(within(grid).queryByRole('button', { name: /18:00/ })).toBeNull();
    expect(grid.compareDocumentPosition(slot)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    expect(screen.getByText('Outside 07:00 to 17:00:')).not.toBeNull();
    expect(within(grid).getByText('Nothing in these hours')).not.toBeNull();
  });

  it('#2035 TC5 says that a door with nothing on it is free', async () => {
    render(scheduleElement({ api: await answerWith(() => []) }));

    expect(await screen.findAllByText('Free')).toHaveLength(1);
  });

  it.each([
    { name: 'it is not known how late', lateMinutes: null },
    { name: 'its window started this minute', lateMinutes: 0 },
  ])('#2035 TC6 says only Late when $name', async ({ lateMinutes }) => {
    const api = await answerWith((slots) =>
      slots.map((entry) => ({ ...entry, late: true, lateMinutes })),
    );
    render(scheduleElement({ api }));

    expect((await doorBars('DOCK-2 Dock 2')).textContent).toContain('Late · ER-7703');
  });

  it('#2035 TC7 opens the slot pressed, and offers Book only to a person who may book', async () => {
    const firstDoor = { id: dockDoor, code: 'DOCK-1', name: 'Dock 1' };
    const onOpenSlot = vi.fn();
    const onBook = vi.fn();
    const api = scheduleApi();
    const { rerender } = render(scheduleElement({ api, onOpenSlot, onBook }));
    fireEvent.click(within(await doorBars('DOCK-2 Dock 2')).getByRole('button'));
    expect(onOpenSlot).toHaveBeenCalledWith(
      expect.objectContaining({ id: bookedSlot }),
      expect.arrayContaining([firstDoor]),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Book a slot on DOCK-1 Dock 1' }));
    expect(onBook).toHaveBeenCalledWith(firstDoor, expect.arrayContaining([firstDoor]));

    rerender(scheduleElement({ api, canBook: false }));
    expect(screen.queryByRole('button', { name: /^Book/ })).toBeNull();
  });

  it('#2035 TC8 reads again after a failed read', async () => {
    const api = scheduleApi();
    vi.spyOn(api, 'dockSchedule').mockRejectedValueOnce(new Error('offline'));
    render(scheduleElement({ api }));
    await screen.findByText('The dock schedule could not be loaded.');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await doorBars('DOCK-1 Dock 1')).not.toBeNull();
  });

  it('#2035 TC9 asks for nothing while the tab is hidden, and reads again when it is shown', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = scheduleApi();
    const dockSchedule = vi.spyOn(api, 'dockSchedule');
    render(scheduleElement({ api }));
    await doorBars('DOCK-1 Dock 1');
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(() => vi.advanceTimersByTimeAsync(WAITING_REFRESH_MS));
    expect(dockSchedule).toHaveBeenCalledTimes(1);

    visibility.mockReturnValue('visible');
    await act(async () => void document.dispatchEvent(new Event('visibilitychange')));
    expect(dockSchedule).toHaveBeenCalledTimes(2);
  });

  it('#2035 reads again after a slot was written, and keeps the schedule when that read fails', async () => {
    const api = scheduleApi();
    const { rerender } = render(scheduleElement({ api }));
    await doorBars('DOCK-1 Dock 1');
    const dockSchedule = vi.spyOn(api, 'dockSchedule').mockRejectedValue(new Error('offline'));
    await act(async () => rerender(scheduleElement({ api, revision: 1 })));

    expect(dockSchedule).toHaveBeenCalledTimes(1);
    expect(await doorBars('DOCK-1 Dock 1')).not.toBeNull();
  });

  it('#2035 drops the answer for a date that is no longer shown', async () => {
    const api = scheduleApi();
    const firstAnswer = await api.dockSchedule({ slotDate: gateSampleScheduleDate });
    let answerFirst: (schedule: Schedule) => void = () => undefined;
    vi.spyOn(api, 'dockSchedule').mockReturnValueOnce(
      new Promise((resolve) => {
        answerFirst = resolve;
      }),
    );
    const { rerender } = render(scheduleElement({ api }));
    rerender(scheduleElement({ api, slotDate: '2026-12-02' }));
    await screen.findAllByText('Free');
    await act(async () => answerFirst(firstAnswer));

    expect(screen.getAllByText('Free')).toHaveLength(3);
  });

  it('#2035 shows no vehicle on another date, as it is on the door now', async () => {
    const api = scheduleApi();
    render(scheduleElement({ api, slotDate: '2026-12-02' }));

    expect(await screen.findAllByText('Free')).toHaveLength(3);
    expect(screen.getByRole('region', { name: 'Dock schedule — 2 Dec 2026' })).not.toBeNull();
  });

  it('#2035 TC10 names the door, the state and the receipts on a focused bar', async () => {
    render(scheduleElement({ api: scheduleApi() }));
    const bar = within(await doorBars('DOCK-3 Dock 3')).getByRole('button', {
      name: /^DOCK-3 Dock 3: Late 1 h · ER-7704\s*09:00 to 10:00$/,
    });
    bar.focus();

    expect(document.activeElement).toBe(bar);
  });

  it('#2035 TC10 has no axe violations', async () => {
    const { container } = render(scheduleElement({ api: scheduleApi() }));
    await doorBars('DOCK-1 Dock 1');
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
