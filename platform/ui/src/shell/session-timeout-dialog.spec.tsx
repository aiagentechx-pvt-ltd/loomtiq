import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { SessionTimeoutDialog, type SessionTimeoutDialogProps } from './session-timeout-dialog';

function renderDialog(props: Partial<SessionTimeoutDialogProps> = {}) {
  const onStay = vi.fn();
  const onSignOut = vi.fn();
  render(
    <UiKitProvider>
      <SessionTimeoutDialog
        open
        secondsLeft={45}
        onStay={onStay}
        onSignOut={onSignOut}
        {...props}
      />
    </UiKitProvider>,
  );
  return { onStay, onSignOut };
}

afterEach(cleanup);

describe('SessionTimeoutDialog', () => {
  it('asks "Still there?" with the time left and says it once to screen readers', () => {
    renderDialog();
    expect(screen.getByRole('dialog', { name: 'Still there?' })).toBeTruthy();
    expect(screen.getByText('0:45')).toBeTruthy();
    expect(screen.getByText('Signing out soon')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(
      'You will be signed out in 45 seconds without activity.',
    );
  });

  it('keeps the announcement as it was while the clock runs, and speaks again at ten seconds', () => {
    const props = { open: true, onStay: vi.fn(), onSignOut: vi.fn() };
    const view = render(
      <UiKitProvider>
        <SessionTimeoutDialog {...props} secondsLeft={45} />
      </UiKitProvider>,
    );
    view.rerender(
      <UiKitProvider>
        <SessionTimeoutDialog {...props} secondsLeft={30} />
      </UiKitProvider>,
    );
    expect(screen.getByText('0:30')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toContain('45 seconds');
    view.rerender(
      <UiKitProvider>
        <SessionTimeoutDialog {...props} secondsLeft={10} />
      </UiKitProvider>,
    );
    expect(screen.getByRole('alert').textContent).toContain('10 seconds');
  });

  it('formats minutes and seconds', () => {
    renderDialog({ secondsLeft: 75 });
    expect(screen.getByText('1:15')).toBeTruthy();
  });

  it('puts focus on Stay signed in and calls onStay', () => {
    const { onStay } = renderDialog();
    const stay = screen.getByRole('button', { name: 'Stay signed in' });
    expect(document.activeElement).toBe(stay);
    fireEvent.click(stay);
    expect(onStay).toHaveBeenCalledTimes(1);
  });

  it('treats Escape as staying, never as signing out', () => {
    const { onStay, onSignOut } = renderDialog();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(onStay).toHaveBeenCalledTimes(1);
    expect(onSignOut).not.toHaveBeenCalled();
  });

  it('signs out on Sign out', () => {
    const { onSignOut } = renderDialog();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });

  it('says when staying failed, and disables the buttons while it is sent', () => {
    renderDialog({ failed: true, busy: true });
    expect(
      screen.getByText('loomtiq could not be reached. Check the connection and try again.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: /Stay signed in/ })).toHaveProperty('disabled', true);
  });
});
