import type { UnloadingEvent } from '@loomtiq/contracts';
import type { ActivityListRow } from '@loomtiq/ui/form';
import type { MessageKey, MessageValues } from '@loomtiq/ui/shell';

type Translate = (key: MessageKey, values?: MessageValues) => string;

const actionWords = {
  start: 'purchasing.unloading.activity.start',
  pause: 'purchasing.unloading.activity.pause',
  resume: 'purchasing.unloading.activity.resume',
  complete: 'purchasing.unloading.activity.complete',
} as const satisfies Record<UnloadingEvent['action'], MessageKey>;

/** A pause names its reason; every other action is named alone. */
function eventText(event: UnloadingEvent, t: Translate): string {
  if (event.action === 'pause' && event.reason !== null) {
    return t('purchasing.unloading.activity.pauseFor', { reason: event.reason });
  }
  return t(actionWords[event.action]);
}

/**
 * The timer events as activity rows, newest first. Two events at the same instant keep the
 * order they were recorded in, the later one first.
 */
export function unloadingActivityRows(
  events: readonly UnloadingEvent[],
  t: Translate,
): ActivityListRow[] {
  return events
    .map((event, position) => ({ event, position }))
    .sort((a, b) => Date.parse(b.event.at) - Date.parse(a.event.at) || b.position - a.position)
    .map(({ event, position }) => ({
      key: `${event.at}-${position}`,
      text: eventText(event, t),
      actor: event.by.name,
      at: event.at,
    }));
}
