import axe from 'axe-core';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider, type UiKitProviderProps } from '../provider/ui-provider';
import { HeldCommandNotice, type HeldCommandNoticeProps } from './held-command-notice';

afterEach(cleanup);

const sentAt = '2026-12-14T23:59:00.000Z';

function show(
  props: Partial<HeldCommandNoticeProps>,
  colorScheme: UiKitProviderProps['colorScheme'] = 'light',
) {
  const onSendAgain = vi.fn();
  const onDrop = vi.fn();
  const { container } = render(
    <UiKitProvider timeZone="UTC" colorScheme={colorScheme}>
      <HeldCommandNotice
        offer={{ kind: 'sendAgain', sentAt }}
        isBusy={false}
        onSendAgain={onSendAgain}
        onDrop={onDrop}
        {...props}
      />
    </UiKitProvider>,
  );
  return { container, onSendAgain, onDrop };
}

describe('held command notice', () => {
  it('#975 TC1 names when it was sent and what, and sends nothing until asked', () => {
    const { onSendAgain, onDrop } = show({ subject: 'TRK-5000' });
    expect(screen.getByRole('status')).toHaveTextContent(/What was sent on 14 Dec 2026.*23:59/);
    expect(screen.getByRole('status')).toHaveTextContent('TRK-5000');
    expect(onSendAgain).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Send it again' }));

    expect(onSendAgain).toHaveBeenCalledOnce();
    expect(onDrop).not.toHaveBeenCalled();
  });

  it('#975 TC1 lets the person drop it, and says to check before entering it again', () => {
    const { onSendAgain, onDrop } = show({});
    expect(screen.getByRole('status')).toHaveTextContent(
      'Check whether it was saved before you enter it again.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Do not send it' }));

    expect(onDrop).toHaveBeenCalledOnce();
    expect(onSendAgain).not.toHaveBeenCalled();
  });

  it('#1077 TC3 adds what sending it again does, while it can be sent again', () => {
    const note = 'The time recorded is the time you send it again.';
    show({ note });
    expect(screen.getByRole('status')).toHaveTextContent(note);
    cleanup();

    show({ note, offer: { kind: 'cannotSend', sentAt } });
    expect(screen.getByRole('status')).not.toHaveTextContent(note);
  });

  it('#975 TC1 tells the person to check one that is too old, with no way to send it', () => {
    show({ offer: { kind: 'cannotSend', sentAt } });

    expect(screen.getByRole('status')).toHaveTextContent(
      'Check whether it was saved before you enter it again.',
    );
    expect(screen.queryByRole('button', { name: 'Send it again' })).toBeNull();
  });

  it('#1129 TC1 says what was sent when it is too old to send again', () => {
    show({ offer: { kind: 'cannotSend', sentAt }, subject: 'TRK-5000' });

    expect(screen.getByRole('status')).toHaveTextContent(
      'TRK-5000 · Check whether it was saved before you enter it again.',
    );
  });

  it('#1129 TC2 only says to check when the screen names no subject', () => {
    show({ offer: { kind: 'cannotSend', sentAt } });

    expect(screen.getByRole('status')).toHaveTextContent(
      /can no longer be sent again\s*Check whether it was saved before you enter it again\./,
    );
  });

  it.each(['light', 'dark'] as const)(
    '#1129 TC3 has no axe violations in %s when it is too old to send again',
    async (colorScheme) => {
      const { container } = show(
        { offer: { kind: 'cannotSend', sentAt }, subject: 'TRK-5000' },
        colorScheme,
      );

      const results = await axe.run(container, { resultTypes: ['violations'] });

      expect(results.violations).toEqual([]);
    },
  );
});
