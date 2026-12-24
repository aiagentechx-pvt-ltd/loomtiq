import type { Connection, OutboundRecordKind, StockMovedEvent } from '@loomtiq/contracts';
import { MS_PER_MINUTE } from './retry-plan';
import { routeEvent } from './routing';

/** A posting that commits late has an earlier instant than ones already read, so each pass looks back. */
const OVERLAP_MS = 10 * MS_PER_MINUTE;

type FlowState = Connection['flows'][number]['state'];

interface IntakeEvent {
  readonly eventId: string;
  readonly eventName: string;
  readonly occurredAt: Date;
  readonly payload: Pick<StockMovedEvent, 'movementId' | 'movementType' | 'reversalOf'>;
}

interface FlowOfConnection {
  readonly flowKey: OutboundRecordKind;
  readonly state: FlowState;
  readonly switchedOnAt: Date | null;
}

/** A delivery that exists already: of one of the events, or of a movement that one of them reverses. */
interface ExistingDelivery {
  readonly sourceEventId: string;
  readonly sourceEventName: string;
  readonly sourceMovementId: string;
  readonly flowKey: OutboundRecordKind;
}

interface IntakePlan<TEvent> {
  /** The events that get a delivery, in the order they came. */
  readonly taken: readonly { readonly event: TEvent; readonly flowKey: OutboundRecordKind }[];
  /** The events of a type nobody knows. */
  readonly notRouted: readonly TEvent[];
}

/** The movement a reversal undoes, or else the movement itself. Deliveries of one key go in order. */
export function orderingKeyOf({
  reversalOf,
  movementId,
}: Pick<StockMovedEvent, 'reversalOf' | 'movementId'>): string {
  return reversalOf ?? movementId;
}

/**
 * The instant from which the next pass reads: some minutes before `readUpTo`, how far the last one
 * came, but never before the first flow was switched on. Null when no flow takes events. A later
 * pass never starts earlier: the cleanup of the outbox deletes events for good on that promise.
 */
export function intakeStartMs(
  flows: readonly Pick<FlowOfConnection, 'state' | 'switchedOnAt'>[],
  readUpTo: Date | null,
): number | null {
  const switchedOn = flows.flatMap(({ state, switchedOnAt }) =>
    state === 'off' || switchedOnAt === null ? [] : [switchedOnAt.getTime()],
  );
  if (switchedOn.length === 0) {
    return null;
  }
  const firstSwitchOn = Math.min(...switchedOn);
  return readUpTo ? Math.max(readUpTo.getTime() - OVERLAP_MS, firstSwitchOn) : firstSwitchOn;
}

/** Paused takes events too: their deliveries wait (design section 11). */
function takes(flow: FlowOfConnection | undefined, { occurredAt }: IntakeEvent): boolean {
  return (
    flow !== undefined &&
    flow.state !== 'off' &&
    flow.switchedOnAt !== null &&
    flow.switchedOnAt <= occurredAt
  );
}

/** One movement can write several events, each with a name of its own. */
export const movementKey = (eventName: string, movementId: string): string =>
  `${eventName} ${movementId}`;

/**
 * Which events get a delivery on which flow. An event that undoes another follows the delivery of
 * the original's event of the same name, and is not sent without one: the two go as a pair or not
 * at all (design section 5). The original can be among the same events, so the order matters.
 */
export function planIntake<TEvent extends IntakeEvent>(intake: {
  readonly events: readonly TEvent[];
  readonly flows: readonly FlowOfConnection[];
  readonly existing: readonly ExistingDelivery[];
}): IntakePlan<TEvent> {
  const flows = new Map(intake.flows.map((flow) => [flow.flowKey, flow]));
  const takenBefore = new Set(intake.existing.map(({ sourceEventId }) => sourceEventId));
  const flowOfMovement = new Map(
    intake.existing.map((delivery) => [
      movementKey(delivery.sourceEventName, delivery.sourceMovementId),
      delivery.flowKey,
    ]),
  );
  const taken: { event: TEvent; flowKey: OutboundRecordKind }[] = [];
  const notRouted: TEvent[] = [];
  for (const event of intake.events) {
    const { movementId, movementType, reversalOf } = event.payload;
    if (takenBefore.has(event.eventId)) {
      continue;
    }
    const route =
      reversalOf === null
        ? routeEvent({ eventName: event.eventName, movementType })
        : (flowOfMovement.get(movementKey(event.eventName, reversalOf)) ?? 'not_sent');
    if (route === 'not_routed') {
      notRouted.push(event);
    } else if (
      route !== 'not_sent' &&
      route !== 'follow_original' &&
      takes(flows.get(route), event)
    ) {
      taken.push({ event, flowKey: route });
      flowOfMovement.set(movementKey(event.eventName, movementId), route);
    }
  }
  return { taken, notRouted };
}
