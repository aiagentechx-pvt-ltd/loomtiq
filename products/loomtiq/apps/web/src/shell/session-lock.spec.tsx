import { cleanup, render, screen } from '@testing-library/react';
import SessionLock from './session-lock';

afterEach(cleanup);

describe('SessionLock', () => {
  // The lock is portalled to the end of body, outside the app's theme root, so it carries its own.
  it('draws its own theme root, so the kit variables reach Sign in again', async () => {
    render(<SessionLock idleMinutes={15} onUnlock={vi.fn()} onNotYou={vi.fn()} />);
    await screen.findByLabelText('Password');
    const submit = screen
      .getAllByRole('button')
      .find((button) => button.getAttribute('type') === 'submit');
    const root = submit?.closest<HTMLElement>('.lq-root');
    expect(root).not.toBeNull();
    expect(root?.style.getPropertyValue('--lq-primary')).not.toBe('');
  });
});
