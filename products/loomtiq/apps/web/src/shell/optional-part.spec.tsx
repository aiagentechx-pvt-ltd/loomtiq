import { render, screen } from '@testing-library/react';
import { vi } from 'vitest';
import { OptionalPart } from './optional-part';

function Broken(): never {
  throw new Error('render failed');
}

describe('OptionalPart', () => {
  it('draws nothing when its part fails, and leaves what is beside it', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    render(
      <>
        <p>Menu and screen</p>
        <OptionalPart>
          <Broken />
        </OptionalPart>
      </>,
    );
    expect(screen.getByText('Menu and screen')).toBeTruthy();
    quiet.mockRestore();
  });

  it('draws its part when it works', () => {
    render(
      <OptionalPart>
        <p>Still there?</p>
      </OptionalPart>,
    );
    expect(screen.getByText('Still there?')).toBeTruthy();
  });

  it('does not draw a part again after it failed', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { rerender } = render(
      <OptionalPart>
        <Broken />
      </OptionalPart>,
    );
    rerender(
      <OptionalPart>
        <p>Still there?</p>
      </OptionalPart>,
    );
    expect(screen.queryByText('Still there?')).toBeNull();
    quiet.mockRestore();
  });
});
