import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { QrCode } from './qr-code';

afterEach(cleanup);

const renderQr = (value: string, scheme: 'light' | 'dark' = 'light') =>
  render(
    <UiKitProvider colorScheme={scheme}>
      <QrCode value={value} />
    </UiKitProvider>,
  );

describe('QrCode', () => {
  it('#73 draws an SVG named by its value', () => {
    const { container } = renderQr('PKG-0001');

    expect(screen.getByRole('img', { name: 'PKG-0001' })).toBeInTheDocument();
    expect(container.querySelector('svg')).not.toBeNull();
  });

  it.each(['', 'a'.repeat(3000)])('#73 shows an error and draws nothing for %j', (value) => {
    const { container } = renderQr(value);

    expect(screen.getByRole('alert')).toBeInTheDocument();
    // The alert's icon is also role=img; the QR itself is an SVG under our span.
    expect(container.querySelector('span[aria-label] svg[viewBox="0 0"]')).toBeNull();
    expect(screen.queryByRole('img', { name: value })).toBeNull();
  });

  it('#73 draws the same markup for the same value', () => {
    const first = renderQr('PKG-0001').container.innerHTML;
    cleanup();
    const second = renderQr('PKG-0001').container.innerHTML;

    expect(second).toBe(first);
  });

  it.each(['light', 'dark'] as const)(
    '#73 keeps black modules on white with no axe violations in %s',
    async (scheme) => {
      const { container } = renderQr('PKG-0001', scheme);

      const markup = container.querySelector('svg')?.outerHTML ?? '';
      expect(markup).toContain('fill="#FFFFFF"');
      expect(markup).toContain('fill="#000000"');

      const results = await axe.run(container, { resultTypes: ['violations'] });
      expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
    },
  );
});
