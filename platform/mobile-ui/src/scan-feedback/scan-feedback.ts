import { Vibration } from 'react-native';

/** One short pulse: the scan was taken. Milliseconds of vibration. */
export const SCAN_ACCEPTED_PATTERN = [0, 80];
/** Two longer pulses with a gap: the scan was refused. Starts with a wait, then buzz, pause, buzz. */
export const SCAN_REFUSED_PATTERN = [0, 200, 120, 200];

/** Vibrates once, briefly, so a gloved hand feels that the scan was taken. */
export function scanAccepted(): void {
  Vibration.vibrate(SCAN_ACCEPTED_PATTERN);
}

/** Vibrates twice, longer, so a gloved hand feels that the scan was refused. */
export function scanRefused(): void {
  Vibration.vibrate(SCAN_REFUSED_PATTERN);
}
