import { randomUUID } from 'node:crypto';
import { inventoryEventNames, type StockMovedEvent } from '@loomtiq/contracts';
import { intakeStartMs, planIntake } from '../domain/intake-plan';
import { eventOf } from './event-fixture';

const { stockMoved, statusChanged } = inventoryEventNames;
const switchedOnAt = new Date('2026-12-21T09:00:00Z');
const posted = new Date('2026-12-21T10:00:00Z');

const flows = [
  { flowKey: 'transfer', state: 'on', switchedOnAt },
  { flowKey: 'status_change', state: 'paused', switchedOnAt },
  { flowKey: 'adjustment', state: 'off', switchedOnAt },
  { flowKey: 'goods_receipt', state: 'off', switchedOnAt: null },
] as const;

function posting(
  payload: StockMovedEvent,
  { eventName = stockMoved, occurredAt = posted }: { eventName?: string; occurredAt?: Date } = {},
) {
  return { eventId: randomUUID(), eventName, occurredAt, payload };
}

const reversalOf = (original: StockMovedEvent) =>
  eventOf('reversal', undefined, { reversalOf: original.movementId });

const flowsTaken = (events: ReturnType<typeof posting>[]) =>
  planIntake({ events, flows, existing: [] }).taken.map(({ flowKey }) => flowKey);

describe('the plan of an intake page', () => {
  it('#496 TC3 takes events of a flow that is on or paused, and none of one that is off', () => {
    expect(
      flowsTaken([
        posting(eventOf('transfer')),
        posting(eventOf('status_change'), { eventName: statusChanged }),
        posting(eventOf('adjustment')),
        posting(eventOf('receipt')),
        posting(eventOf('issue_production')),
      ]),
    ).toEqual(['transfer', 'status_change']);
  });

  it('#496 TC3 takes an event posted at the switch-on instant, and none before it', () => {
    const before = new Date(switchedOnAt.getTime() - 1);

    expect(flowsTaken([posting(eventOf('transfer'), { occurredAt: before })])).toEqual([]);
    expect(flowsTaken([posting(eventOf('transfer'), { occurredAt: switchedOnAt })])).toEqual([
      'transfer',
    ]);
  });

  it('#496 TC5 takes a reversal on the flow of its original, also from the same page', () => {
    const original = eventOf('transfer');

    expect(flowsTaken([posting(original), posting(reversalOf(original))])).toEqual([
      'transfer',
      'transfer',
    ]);
  });

  it('#496 TC5 takes no reversal of a movement that was not taken', () => {
    const putAway = eventOf('put_away');

    expect(flowsTaken([posting(putAway), posting(reversalOf(putAway))])).toEqual([]);
  });

  it('#496 TC4 takes a status change and its reversal once each, through their status events', () => {
    const change = eventOf('status_change');
    const undo = reversalOf(change);

    const { taken } = planIntake({
      events: [
        posting(change),
        posting(change, { eventName: statusChanged }),
        posting(undo),
        posting(undo, { eventName: statusChanged }),
      ],
      flows,
      existing: [],
    });

    expect(taken.map(({ event }) => event.eventName)).toEqual([statusChanged, statusChanged]);
  });

  it('#496 TC5 follows an original that an earlier pass took', () => {
    const original = eventOf('transfer');
    const { taken } = planIntake({
      events: [posting(reversalOf(original))],
      flows,
      existing: [
        {
          sourceEventId: randomUUID(),
          sourceEventName: stockMoved,
          sourceMovementId: original.movementId,
          flowKey: 'transfer',
        },
      ],
    });

    expect(taken.map(({ flowKey }) => flowKey)).toEqual(['transfer']);
  });

  it('#496 TC3 reports an event of a type nobody knows', () => {
    const unknown = posting(eventOf('recount'));

    expect(planIntake({ events: [unknown], flows, existing: [] })).toEqual({
      taken: [],
      notRouted: [unknown],
    });
  });
});

describe('where the next intake pass starts', () => {
  const later = new Date('2026-12-21T12:00:00Z');
  const twoFlows = [
    { state: 'on', switchedOnAt: later },
    { state: 'paused', switchedOnAt },
    { state: 'off', switchedOnAt: new Date('2026-12-20T00:00:00Z') },
  ] as const;

  it('#1337 TC4 is the first switch-on instant of the flows that are on or paused, before the first pass', () => {
    expect(intakeStartMs(twoFlows, null)).toBe(switchedOnAt.getTime());
  });

  it('#1337 TC3 is ten minutes before the last event read, but never before the switch-on', () => {
    expect(intakeStartMs(twoFlows, later)).toBe(Date.parse('2026-12-21T11:50:00Z'));
    expect(intakeStartMs(twoFlows, new Date('2026-12-21T09:05:00Z'))).toBe(switchedOnAt.getTime());
  });

  it('#1337 TC4 is nowhere while every flow is off', () => {
    expect(intakeStartMs([{ state: 'off', switchedOnAt }], later)).toBeNull();
    expect(intakeStartMs([], null)).toBeNull();
  });
});
