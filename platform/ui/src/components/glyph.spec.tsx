import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { Glyph } from './glyph';

afterEach(cleanup);

describe('Glyph', () => {
  it('#653 TC1 draws the monitor for a shared device as a decorative line glyph', () => {
    const { container } = render(<Glyph name="monitor" />);

    const drawn = container.querySelector('svg');
    expect(drawn?.getAttribute('aria-hidden')).toBe('true');
    expect(drawn?.querySelector('rect')).not.toBeNull();
  });
});
