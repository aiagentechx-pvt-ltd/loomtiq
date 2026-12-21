import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { ConnectionStatusChip, OfflineConnectionBanner } from './connection-state';

afterEach(cleanup);

describe('shell connection state', () => {
  it('#554 TC2 shows offline chip and banner with queued count', () => {
    render(
      <UiKitProvider>
        <ConnectionStatusChip online={false} queued={3} />
        <OfflineConnectionBanner queued={3} />
      </UiKitProvider>,
    );
    expect(screen.getByText('Offline · 3 waiting')).toBeTruthy();
    const banner = document.querySelector('.lq-connection-banner');
    expect(banner).toHaveAttribute('role', 'status');
    expect(banner).toHaveAttribute('aria-live', 'polite');
    expect(screen.getByText('Offline. Changes are kept on this device.')).toBeTruthy();
    expect(screen.getByText('3 waiting')).toBeTruthy();
  });

  it('#554 TC2 shows sending chip when online with a queue', () => {
    render(
      <UiKitProvider>
        <ConnectionStatusChip online queued={2} />
      </UiKitProvider>,
    );
    expect(screen.getByText('Sending 2')).toBeTruthy();
  });

  it('#554 TC2 shows nothing when online with an empty queue', () => {
    render(
      <UiKitProvider>
        <ConnectionStatusChip online queued={0} />
      </UiKitProvider>,
    );
    expect(screen.queryByRole('status')).toBeNull();
    expect(document.querySelector('.ant-tag')).toBeNull();
  });
});
