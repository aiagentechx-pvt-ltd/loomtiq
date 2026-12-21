import { translate, type MessageKey } from '@loomtiq/i18n';

/** The four reasons a pause offers: the kit has no text field yet. */
export const PAUSE_REASONS = [
  'floor.receive.pauseReason.break',
  'floor.receive.pauseReason.waiting',
  'floor.receive.pauseReason.equipment',
  'floor.receive.pauseReason.other',
] as const satisfies readonly MessageKey[];

export type PauseReason = (typeof PAUSE_REASONS)[number];

const OTHER_REASON: PauseReason = 'floor.receive.pauseReason.other';
/** "Other" alone says nothing to the person who reads the reason later, so it is sent with where it came from. */
const OTHER_REASON_SENT = 'Other reason (chosen in the field app)';

/**
 * The reason as it is stored. The event is read by people in other languages, so it is always the
 * English catalogue text, whatever language the worker reads on screen.
 */
export function reasonSent(reason: PauseReason): string {
  return reason === OTHER_REASON ? OTHER_REASON_SENT : translate(reason, undefined, 'en');
}
