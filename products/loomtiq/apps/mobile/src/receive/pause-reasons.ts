import { translate, type MessageKey } from '@loomtiq/i18n';

/** The reasons a pause offers ready made; any other reason is typed. */
export const FIXED_PAUSE_REASONS = [
  'floor.receive.pauseReason.break',
  'floor.receive.pauseReason.waiting',
  'floor.receive.pauseReason.equipment',
] as const satisfies readonly MessageKey[];

export type FixedPauseReason = (typeof FIXED_PAUSE_REASONS)[number];

/**
 * A fixed reason as it is stored. The event is read by people in other languages, so it is always
 * the English catalogue text, whatever language the worker reads on screen.
 */
export function reasonSent(reason: FixedPauseReason): string {
  return translate(reason, undefined, 'en');
}
