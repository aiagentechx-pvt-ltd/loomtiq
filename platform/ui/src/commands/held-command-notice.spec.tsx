import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { HeldCommandNotice, type HeldCommandNoticeProps } from './held-command-notice';

afterEach(cleanup);

const sentAt = '2026-12-14T23:59:00.000Z';

function show(props: Partial<HeldCommandNoticeProps>) {
  const onSendAgain = vi.fn();
  const onDrop = vi.fn();
  render(
    <UiKitProvider timeZone="UTC">
      <HeldCommandNotice
        offer={{ kind: 'sendAgain', sentAt }}
        isBusy={false}
        onSendAgain={onSendAgain}
        onDrop={onDrop}
        {...props}
      />
    </UiKitProvider>,
  );
  return { onSendAgain, onDrop };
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
});
