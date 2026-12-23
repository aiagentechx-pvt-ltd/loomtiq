import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import {
  deleteKeptCommand,
  forgetOldCommands,
  FORGET_AFTER_DAYS,
  keepCommand,
  placeKeyOf,
  readKeptCommand,
  SEND_AGAIN_DAYS,
} from './kept-commands';

const receiptRetentionDays = 90;
const schema = z.object({ commandId: z.string(), businessDate: z.iso.date() });
const command = { commandId: 'id-1', businessDate: '2026-12-14' };
const owner = { tenantId: 'tenant-1', personId: 'person-1', branchId: 'branch-1' };
const placeKey = placeKeyOf(owner, 'issue:request-1');
const sentAt = new Date('2026-12-14T23:59:00.000Z');

function daysLater(days: number, extraMs = 0): Date {
  return new Date(sentAt.getTime() + days * 86_400_000 + extraMs);
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('kept commands', () => {
  it('#975 TC1 gives back the same body with the instant of its first send', () => {
    keepCommand(placeKey, command, sentAt);

    const kept = readKeptCommand(placeKey, schema, daysLater(1));

    expect(kept).toMatchObject({ command, sentAt: sentAt.toISOString() });
  });

  it.each([
    ['person', { ...owner, personId: 'person-2' }, 'issue:request-1'],
    ['tenant', { ...owner, tenantId: 'tenant-2' }, 'issue:request-1'],
    ['branch', { ...owner, branchId: 'branch-2' }, 'issue:request-1'],
    ['record', owner, 'issue:request-10'],
  ])('#975 TC1 gives nothing to another %s', (_, otherOwner, place) => {
    keepCommand(placeKey, command, sentAt);

    expect(readKeptCommand(placeKeyOf(otherOwner, place), schema, sentAt)).toBeNull();
    expect(readKeptCommand(placeKey, schema, sentAt)).not.toBeNull();
  });

  it('#975 TC1 keeps the commands of two tabs apart and gives the oldest first', () => {
    const first = keepCommand(placeKey, command, sentAt);
    const second = { ...command, commandId: 'id-2' };
    keepCommand(placeKey, second, daysLater(1));
    expect(readKeptCommand(placeKey, schema, daysLater(1))?.command).toEqual(command);

    deleteKeptCommand(first.entryKey ?? '');

    expect(readKeptCommand(placeKey, schema, daysLater(1))?.command).toEqual(second);
  });

  it('#975 TC1 may be sent again only well before the server deletes its receipt', () => {
    expect(SEND_AGAIN_DAYS).toBeLessThan(receiptRetentionDays / 2);
    keepCommand(placeKey, command, sentAt);

    expect(readKeptCommand(placeKey, schema, daysLater(SEND_AGAIN_DAYS))?.command).toEqual(command);
    expect(readKeptCommand(placeKey, schema, daysLater(SEND_AGAIN_DAYS, 1))).toMatchObject({
      command: null,
      sentAt: sentAt.toISOString(),
    });
  });

  it('#975 TC1 keeps nothing of the body once it can no longer be sent, whoever sent it', () => {
    const { entryKey } = keepCommand(placeKey, command, sentAt);

    forgetOldCommands(daysLater(SEND_AGAIN_DAYS, 1));

    expect(localStorage.getItem(entryKey ?? '')).toBe(
      JSON.stringify({ sentAt: sentAt.toISOString() }),
    );
  });

  it('#975 TC1 gives the command that can be sent before an older one that cannot', () => {
    keepCommand(placeKey, command, sentAt);
    const newer = { ...command, commandId: 'id-2' };
    const { entryKey } = keepCommand(placeKey, newer, daysLater(SEND_AGAIN_DAYS));
    const now = daysLater(SEND_AGAIN_DAYS + 1);
    expect(readKeptCommand(placeKey, schema, now)?.command).toEqual(newer);

    deleteKeptCommand(entryKey ?? '');

    expect(readKeptCommand(placeKey, schema, now)).toMatchObject({ command: null });
  });

  it('#975 TC1 cannot be sent again when it is dated further ahead than its life', () => {
    keepCommand(placeKey, command, daysLater(SEND_AGAIN_DAYS + 1));

    expect(readKeptCommand(placeKey, schema, sentAt)?.command).toBeNull();
  });

  it('#975 TC1 deletes what is past its last day, whoever it belongs to', () => {
    keepCommand(placeKeyOf({ ...owner, personId: 'person-2' }, 'gateIn'), command, sentAt);

    readKeptCommand(placeKey, schema, daysLater(FORGET_AFTER_DAYS, 1));

    expect(localStorage).toHaveLength(0);
  });

  it.each(['not json', '[]', '{"command":{}}', '{"sentAt":"yesterday","command":{}}'])(
    '#975 TC1 drops the broken entry %s',
    (text) => {
      localStorage.setItem(`${placeKey}entry-1`, text);

      expect(readKeptCommand(placeKey, schema, sentAt)).toBeNull();
      expect(localStorage).toHaveLength(0);
    },
  );

  it('#975 TC1 cannot send again a body the screen no longer accepts', () => {
    keepCommand(placeKey, { commandId: 'id-1', businessDate: 'tomorrow' }, sentAt);

    expect(readKeptCommand(placeKey, schema, sentAt)).toMatchObject({ command: null });
  });

  it('#975 TC1 leaves other values of the browser alone', () => {
    localStorage.setItem('loomtiq.layout.v4', 'kept by the shell');

    readKeptCommand(placeKey, schema, sentAt);

    expect(localStorage.getItem('loomtiq.layout.v4')).toBe('kept by the shell');
  });

  it('#975 TC1 works without storage: nothing is kept and nothing fails', () => {
    const kept = keepCommand(placeKey, command, sentAt);
    const blocked = () => {
      throw new DOMException('Blocked', 'SecurityError');
    };
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'key').mockImplementation(blocked);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(blocked);

    expect(keepCommand(placeKey, command, sentAt)).toMatchObject({ entryKey: null, command });
    expect(readKeptCommand(placeKey, schema, sentAt)).toBeNull();
    expect(() => forgetOldCommands(sentAt)).not.toThrow();
    expect(() => deleteKeptCommand(kept.entryKey ?? '')).not.toThrow();
  });
});
