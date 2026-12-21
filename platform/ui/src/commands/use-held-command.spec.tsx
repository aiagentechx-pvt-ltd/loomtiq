import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useHeldCommand } from './use-held-command';

const unknownWords = 'The result is not known. Press again: sending it again is safe.';

const command = { commandId: 'id-1', businessDate: '2026-12-14' };

function failure(outcome: string, status: number, message = 'Server words.') {
  return Object.assign(new Error(message), { outcome, status });
}

function setUp() {
  const { result } = renderHook(() => useHeldCommand<typeof command>());
  async function sendFailing(error: Error) {
    await act(async () => {
      await result.current.send(command, () => Promise.reject(error)).catch(() => undefined);
    });
  }
  return { result, sendFailing };
}

describe('useHeldCommand', () => {
  it('#967 TC1 holds the command after a lost answer and lets it go once it is accepted', async () => {
    const { result, sendFailing } = setUp();
    expect(result.current.held).toBeNull();

    await sendFailing(new TypeError('Failed to fetch'));
    expect(result.current.held).toBe(command);

    await act(async () => {
      await result.current.send(command, () => Promise.resolve('saved'));
    });
    expect(result.current.held).toBeNull();
  });

  it('#967 TC2 keeps holding a command that is turned away after a lost answer', async () => {
    const { result, sendFailing } = setUp();
    await sendFailing(failure('unknown', 504));

    await sendFailing(failure('notJudged', 401));

    expect(result.current.held).toBe(command);
  });

  it('#967 TC2 holds nothing when the only send was turned away', async () => {
    const { result, sendFailing } = setUp();

    await sendFailing(failure('notJudged', 403));

    expect(result.current.held).toBeNull();
  });

  it('#967 TC3 lets the command go when the server refuses it', async () => {
    const { result, sendFailing } = setUp();
    await sendFailing(failure('unknown', 504));

    await sendFailing(failure('refused', 409));

    expect(result.current.held).toBeNull();
  });

  it('#967 TC1 says the result is not known, also when a held command is then not allowed', async () => {
    const { result, sendFailing } = setUp();
    const forbidden = failure('notJudged', 403, 'You may not do this.');
    expect(result.current.notJudgedWords(new TypeError('Failed to fetch'))).toBe(unknownWords);
    expect(result.current.notJudgedWords(forbidden)).toBe('You may not do this.');
    expect(result.current.notJudgedWords(failure('notJudged', 401))).toBe(
      'Your sign-in has ended. Sign in again, then try again.',
    );

    await sendFailing(failure('unknown', 504));

    expect(result.current.notJudgedWords(forbidden)).toBe(`You may not do this. ${unknownWords}`);
    // The sign-in page replaces this screen, so "press again" would send a new command.
    expect(result.current.notJudgedWords(failure('notJudged', 401))).toBe(
      'Your sign-in has ended, and it is not known whether this was saved. Sign in again and check it before you repeat it.',
    );
  });
});
