import { z } from 'zod';
import { newCommandId } from './command-id';
import type { CommandOwner } from './command-owner';

const KEY_PREFIX = 'loomtiq.keptCommand.v1:';
const MILLISECONDS_PER_DAY = 86_400_000;

/**
 * How long after its first send a kept command may be sent again. The server recognises a repeated
 * command by its receipt and deletes receipts after 90 days (`COMMAND_RECEIPT_RETENTION_DAYS` in
 * `platform/write`); a command sent again after that would be saved twice. A week covers a holiday
 * and stays far inside the 90 days.
 */
export const SEND_AGAIN_DAYS = 7;

/**
 * When a kept command is deleted, whoever it belongs to: its body can name people, and its owner
 * may never use this browser again. Until then the owner is told that it is too old to send.
 */
export const FORGET_AFTER_DAYS = 14;

/** What storage holds. Anybody can change it in the browser, so it is checked on every read. */
const entrySchema = z.object({ sentAt: z.iso.datetime(), command: z.unknown() });

export interface KeptCommand<Command> {
  /** The storage key, or null when the browser could not store it. */
  entryKey: string | null;
  /** The instant of the first send. Sending again does not renew it. */
  sentAt: string;
  /** Null when it may not be sent again: too old, or no longer a command this screen can send. */
  command: Command | null;
}

/**
 * The start of the storage keys of one place's commands. A place is a screen and, when the screen
 * works on one record, that record. The branch is part of it because a command is saved in the
 * branch that is active when it is sent.
 */
export function placeKeyOf(owner: CommandOwner, place: string): string {
  const { tenantId, personId, branchId } = owner;
  return `${KEY_PREFIX}${JSON.stringify([tenantId, personId, branchId, place])}:`;
}

/** Days since the instant. A clock that was put right counts the same in both directions. */
function daysFrom(sentAt: string, now: Date): number {
  return Math.abs(now.getTime() - Date.parse(sentAt)) / MILLISECONDS_PER_DAY;
}

function parseEntry(text: string | null) {
  try {
    return entrySchema.safeParse(JSON.parse(text ?? '')).data;
  } catch {
    // Text that is not JSON is a broken entry, the same as JSON of another shape.
    return undefined;
  }
}

function keptKeys(): string[] {
  return Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).filter(
    (key): key is string => key?.startsWith(KEY_PREFIX) ?? false,
  );
}

/** Deletes every broken entry and every one past `FORGET_AFTER_DAYS`, and returns the others. */
function readEntries(now: Date) {
  return keptKeys().flatMap((entryKey) => {
    const entry = parseEntry(localStorage.getItem(entryKey));
    if (entry === undefined || daysFrom(entry.sentAt, now) > FORGET_AFTER_DAYS) {
      localStorage.removeItem(entryKey);
      return [];
    }
    return [{ entryKey, ...entry }];
  });
}

/** The oldest command kept at the place, or null when there is none or storage cannot be read. */
export function readKeptCommand<Command>(
  placeKey: string,
  schema: z.ZodType<Command>,
  now: Date,
): KeptCommand<Command> | null {
  try {
    const [oldest] = readEntries(now)
      .filter((entry) => entry.entryKey.startsWith(placeKey))
      .sort((left, right) => left.sentAt.localeCompare(right.sentAt));
    if (oldest === undefined) {
      return null;
    }
    const canSendAgain = daysFrom(oldest.sentAt, now) <= SEND_AGAIN_DAYS;
    const command = canSendAgain ? (schema.safeParse(oldest.command).data ?? null) : null;
    return { ...oldest, command };
  } catch {
    // Storage is blocked: the screen works, and nothing was kept.
    return null;
  }
}

/**
 * Keeps a command under a key of its own, so that two tabs on one screen never replace or delete
 * each other's. `entryKey` is null when the browser could not store it.
 */
export function keepCommand<Command>(
  placeKey: string,
  command: Command,
  now: Date,
): KeptCommand<Command> {
  const sentAt = now.toISOString();
  const entryKey = `${placeKey}${newCommandId()}`;
  try {
    localStorage.setItem(entryKey, JSON.stringify({ sentAt, command }));
    return { entryKey, sentAt, command };
  } catch {
    // Storage is blocked or full: the command is held by the open screen only.
    return { entryKey: null, sentAt, command };
  }
}

export function deleteKeptCommand(entryKey: string): void {
  try {
    localStorage.removeItem(entryKey);
  } catch {
    // Storage is blocked, so nothing was kept.
  }
}
