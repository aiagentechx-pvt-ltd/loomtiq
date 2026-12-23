import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { RequestFailure } from '../http/screen-http';
import { CommandOwnerProvider } from './command-owner';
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

  it('#161 holds the command when the call got no complete answer', async () => {
    const { result, sendFailing } = setUp();

    await sendFailing(new RequestFailure('request_timeout', 'request-1', undefined));

    expect(result.current.held).toBe(command);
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

const commandPlace = {
  place: 'issue:request-1',
  schema: z.object({ commandId: z.string(), businessDate: z.string() }),
};
const firstSend = new Date('2026-12-14T23:59:00.000Z');
const lostAnswer = new TypeError('Failed to fetch');

/** Opens the screen as a person, as after a reload or a sign-in. */
function openScreen({
  personId = 'person-1',
  place = commandPlace.place,
  schema = commandPlace.schema,
} = {}) {
  const signedIn = ({ children }: { children: ReactNode }) => (
    <CommandOwnerProvider owner={{ tenantId: 'tenant-1', personId, branchId: 'branch-1' }}>
      {children}
    </CommandOwnerProvider>
  );
  const { result, unmount, rerender } = renderHook(
    (current: { place: string }) => useHeldCommand({ schema, place: current.place }),
    { wrapper: signedIn, initialProps: { place } },
  );
  async function sendTo(post: () => Promise<unknown>, sent = result.current.held ?? command) {
    await act(async () => {
      await result.current.send(sent, post).catch(() => undefined);
    });
  }
  return { result, unmount, rerender, sendTo };
}

function isLeavingAsked(): boolean {
  const leaving = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(leaving);
  return leaving.defaultPrevented;
}

describe('useHeldCommand with a place in the browser', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'], now: firstSend });
  });
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('#975 TC1 offers the same command to the same person after a lost answer', async () => {
    const before = openScreen();
    await before.sendTo(() => Promise.reject(lostAnswer));
    expect(before.result.current.offer).toBeNull();
    before.unmount();

    const after = openScreen();

    expect(after.result.current.held).toEqual(command);
    expect(after.result.current.offer).toEqual({
      kind: 'sendAgain',
      sentAt: firstSend.toISOString(),
    });
  });

  it('#975 TC1 offers nothing to another person, and still offers it to the first', async () => {
    const first = openScreen();
    await first.sendTo(() => Promise.reject(lostAnswer));
    first.unmount();

    const other = openScreen({ personId: 'person-2' });
    expect(other.result.current).toMatchObject({ held: null, offer: null });
    await other.sendTo(() => Promise.resolve('saved'));
    other.unmount();

    expect(openScreen().result.current.held).toEqual(command);
  });

  it.each([
    ['accepted', () => Promise.resolve('saved')],
    ['refused', () => Promise.reject(failure('refused', 409))],
  ])('#975 TC1 does not offer it again once it was %s', async (_, answer) => {
    const before = openScreen();
    await before.sendTo(() => Promise.reject(lostAnswer));
    before.unmount();
    const after = openScreen();

    await after.sendTo(answer);

    expect(after.result.current).toMatchObject({ held: null, offer: null });
    after.unmount();
    expect(openScreen().result.current).toMatchObject({ held: null, offer: null });
  });

  it('#975 TC1 does not offer it again once the person dropped it', async () => {
    const before = openScreen();
    await before.sendTo(() => Promise.reject(lostAnswer));
    before.unmount();
    const after = openScreen();

    act(() => after.result.current.dropOffer());

    expect(after.result.current).toMatchObject({ held: null, offer: null });
    after.unmount();
    expect(openScreen().result.current.offer).toBeNull();
  });

  it('#975 TC1 says that it was already saved when a release changed the body in between', async () => {
    const before = openScreen();
    await before.sendTo(() => Promise.reject(lostAnswer));
    before.unmount();
    const withNewDefault = commandPlace.schema.extend({ priority: z.string().default('normal') });
    const after = openScreen({ schema: withNewDefault });
    expect(after.result.current.held).toEqual({ ...command, priority: 'normal' });
    const alreadySaved = failure('alreadySaved', 409, 'Used with different content.');

    await after.sendTo(() => Promise.reject(alreadySaved));

    expect(after.result.current).toMatchObject({ held: null, offer: null });
    expect(after.result.current.notJudgedWords(alreadySaved)).toBe(
      'This was already saved the first time it was sent. Check it. To enter the same again on purpose, reload the page first.',
    );
    after.unmount();
    expect(openScreen().result.current.offer).toBeNull();
  });

  it('#975 TC1 offers the command of another tab once the first one is settled', async () => {
    const [first, second] = [openScreen(), openScreen()];
    await first.sendTo(() => Promise.reject(lostAnswer));
    vi.setSystemTime(new Date('2026-12-15T08:00:00.000Z'));
    const other = { ...command, commandId: 'id-2' };
    await second.sendTo(() => Promise.reject(lostAnswer), other);
    first.unmount();
    second.unmount();
    const after = openScreen();
    expect(after.result.current.held).toEqual(command);

    await after.sendTo(() => Promise.resolve('saved'));

    expect(after.result.current.held).toEqual(other);
    expect(after.result.current.offer?.kind).toBe('sendAgain');
  });

  it('#975 TC1 keeps offering it with its first instant while the answer stays lost', async () => {
    const before = openScreen();
    await before.sendTo(() => Promise.reject(lostAnswer));
    before.unmount();
    vi.setSystemTime(new Date('2026-12-16T08:00:00.000Z'));
    const after = openScreen();
    await after.sendTo(() => Promise.reject(lostAnswer));
    await after.sendTo(() => Promise.reject(failure('notJudged', 401)));
    after.unmount();

    const later = openScreen().result.current;

    expect(later.held).toEqual(command);
    expect(later.offer?.sentAt).toBe(firstSend.toISOString());
  });

  it('#975 TC1 offers a command whose page was closed before the answer came', () => {
    const before = openScreen();
    act(() => {
      void before.result.current.send(command, () => new Promise(() => undefined));
    });
    before.unmount();

    expect(openScreen().result.current.held).toEqual(command);
  });

  it('#975 TC1 forgets a command that was turned away and never sent before', async () => {
    const before = openScreen();
    await before.sendTo(() => Promise.reject(failure('notJudged', 401)));
    before.unmount();

    expect(openScreen().result.current).toMatchObject({ held: null, offer: null });
  });

  it('#975 TC1 says a week-old command is too old and leaves the screen free', async () => {
    const before = openScreen();
    await before.sendTo(() => Promise.reject(lostAnswer));
    before.unmount();
    vi.setSystemTime(new Date('2026-12-22T00:00:00.000Z'));
    const after = openScreen();
    expect(after.result.current).toMatchObject({ held: null, offer: { kind: 'cannotSend' } });

    await after.sendTo(() => Promise.resolve('saved'), { ...command, commandId: 'id-2' });
    expect(after.result.current.offer?.kind).toBe('cannotSend');
    act(() => after.result.current.dropOffer());
    after.unmount();

    expect(openScreen().result.current.offer).toBeNull();
  });

  it('#975 TC1 an old offer dropped during a send leaves no offer once that send is saved', async () => {
    const before = openScreen();
    await before.sendTo(() => Promise.reject(lostAnswer));
    before.unmount();
    vi.setSystemTime(new Date('2026-12-22T00:00:00.000Z'));
    const { result, sendTo } = openScreen();

    await sendTo(
      async () => {
        act(() => result.current.dropOffer());
      },
      { ...command, commandId: 'id-2' },
    );

    expect(result.current).toMatchObject({ held: null, offer: null });
  });

  it('#975 TC1 removes the body of a week-old command when the app opens', async () => {
    const before = openScreen();
    await before.sendTo(() => Promise.reject(lostAnswer));
    before.unmount();
    vi.setSystemTime(new Date('2026-12-22T00:00:00.000Z'));

    openScreen({ personId: 'person-2' });

    expect(JSON.stringify(localStorage)).not.toContain(command.commandId);
  });

  it('#975 TC1 reads the other record when the screen moves to it', async () => {
    const screen = openScreen();
    await screen.sendTo(() => Promise.reject(lostAnswer));

    screen.rerender({ place: 'issue:request-2' });
    expect(screen.result.current).toMatchObject({ held: null, offer: null });

    screen.rerender({ place: commandPlace.place });
    expect(screen.result.current.held).toEqual(command);
  });

  it('#975 TC1 says after a sign-in that ended that the screen will offer it', async () => {
    const screen = openScreen();
    await screen.sendTo(() => Promise.reject(lostAnswer));

    expect(screen.result.current.notJudgedWords(failure('notJudged', 401))).toBe(
      'Your sign-in has ended, and it is not known whether this was saved. Sign in again and open this screen: you can then send it again safely.',
    );
  });

  it('#975 TC1 promises no offer when the browser could not keep it', async () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Full', 'QuotaExceededError');
    });
    const screen = openScreen();
    await screen.sendTo(() => Promise.reject(lostAnswer));

    expect(screen.result.current.held).toBe(command);
    expect(screen.result.current.notJudgedWords(failure('notJudged', 401))).toBe(
      'Your sign-in has ended, and it is not known whether this was saved. Sign in again and check it before you repeat it.',
    );
  });

  it('#975 TC1 asks before the page is left while a result is not known', async () => {
    const screen = openScreen();
    expect(isLeavingAsked()).toBe(false);
    act(() => {
      void screen.result.current.send(command, () => Promise.reject(lostAnswer)).catch(() => null);
    });
    expect(isLeavingAsked()).toBe(true);

    await act(async () => undefined);
    expect(screen.result.current.held).toEqual(command);
    expect(isLeavingAsked()).toBe(true);

    await screen.sendTo(() => Promise.resolve('saved'));
    expect(isLeavingAsked()).toBe(false);
  });
});
