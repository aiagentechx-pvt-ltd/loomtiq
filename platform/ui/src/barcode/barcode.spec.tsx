import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { Barcode } from './barcode';

afterEach(cleanup);

const renderBarcode = (value: string, scheme: 'light' | 'dark' = 'light') =>
  render(
    <UiKitProvider colorScheme={scheme}>
      <Barcode value={value} />
    </UiKitProvider>,
  );

describe('Barcode', () => {
  it('#72 TC1 draws an SVG named by its value', () => {
    const { container } = renderBarcode('PKG-0001');

    expect(screen.getByRole('img', { name: 'PKG-0001' })).toBeInTheDocument();
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it.each(['Pé', 'a\tb', ''])('#72 TC2 shows an error and draws nothing for %j', (value) => {
    const { container } = renderBarcode(value);

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(container.querySelector('path[stroke]')).toBeNull();
  });

  it('#72 TC3 draws the same markup for the same value', () => {
    const first = renderBarcode('PKG-0001').container.innerHTML;
    cleanup();
    const second = renderBarcode('PKG-0001').container.innerHTML;

    expect(second).toBe(first);
  });

  it.each(['light', 'dark'] as const)(
    '#72 TC4 keeps black bars on white with a quiet zone and no axe violations in %s',
    async (scheme) => {
      const { container } = renderBarcode('PKG-0001', scheme);

      const markup = container.querySelector('svg')?.outerHTML ?? '';
      expect(markup).toContain('fill="#FFFFFF"');
      expect(markup).toContain('stroke="#000000"');
      expect(markup).not.toMatch(/stroke="#(?!000000)/);
      const firstBar = /M(\d+) /.exec(markup);
      expect(Number(firstBar?.[1])).toBeGreaterThanOrEqual(20);

      const results = await axe.run(container, { resultTypes: ['violations'] });
      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    },
  );
});
