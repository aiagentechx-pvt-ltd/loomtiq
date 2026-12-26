import type { DispenseCommand } from '@loomtiq/contracts';
import type { DispenseWork } from './dispense-steps';

/** A dispensing that was sent and whose answer is not here, with what the screen showed for it. */
export interface SentDispensing {
  command: DispenseCommand;
  itemCode: string;
  work: DispenseWork;
}

/**
 * By employee code. It is kept outside the screen, because Back or an idle sign-out can take the
 * screen away before the answer comes. Entered afresh, the same dispensing would get a new
 * `commandId` and post twice (rule 11). It lasts as long as the app runs.
 */
export const unansweredDispensings = new Map<string, SentDispensing>();
