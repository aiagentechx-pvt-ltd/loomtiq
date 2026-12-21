import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { ScanField } from './scan-field';
import { ScanResult } from './scan-result';

afterEach(cleanup);

const wrap = (node: ReactNode) => render(<UiKitProvider colorScheme="light">{node}</UiKitProvider>);

// The first render of the kit is slow. Pay for it here, under the hook's timeout, so no test's own
// timeout carries it.
beforeAll(() => {
  wrap(
    <>
      <ScanField labelKey="scan.label" onScan={vi.fn()} />
      <ScanResult tone="ok" word="OK" detail="Package accepted for receiving." />
    </>,
  );
  cleanup();
});

describe('ScanResult', () => {
  it('#546 TC1 announces the result in a polite live region and keeps focus in the scan field', async () => {
    const onScan = vi.fn();
    wrap(
      <>
        <ScanField labelKey="scan.label" onScan={onScan} />
        <ScanResult tone="ok" word="OK" detail="Package accepted for receiving." />
      </>,
    );
    const box = screen.getByRole('textbox', { name: 'Scan a code' });
    await waitFor(() => {
      expect(box).toHaveFocus();
    });

    const region = screen.getByRole('status');
    expect(region).toHaveAttribute('aria-live', 'polite');
    expect(region).toHaveTextContent('OK');
    expect(region).toHaveTextContent('Package accepted for receiving.');
  });

  it('#546 TC1 uses an alert live region for a problem tone', () => {
    wrap(<ScanResult tone="problem" word="Defect" detail="Points over the limit." />);

    const region = screen.getByRole('alert');
    expect(region).not.toHaveAttribute('aria-live', 'polite');
    expect(region).toHaveTextContent('Defect');
  });

  it('#546 TC2 shows Undo only while the caller allows it', async () => {
    const onUndo = vi.fn();
    const { rerender } = wrap(
      <ScanResult tone="warning" word="Warning" detail="Check the length." undo={{ onUndo }} />,
    );

    await userEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onUndo).toHaveBeenCalledTimes(1);

    rerender(
      <UiKitProvider colorScheme="light">
        <ScanResult tone="warning" word="Warning" detail="Check the length." />
      </UiKitProvider>,
    );
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('#546 TC1 draws each last scan with that row tone shape', () => {
    wrap(
      <ScanResult
        tone="ok"
        word="OK"
        detail="Accepted."
        lastScans={[
          {
            key: 'a',
            code: 'PK-1',
            word: 'OK',
            tone: 'ok',
            at: '2026-12-16T08:00:00.000Z',
          },
          {
            key: 'b',
            code: 'PK-2',
            word: 'Defect',
            tone: 'problem',
            at: '2026-12-16T07:00:00.000Z',
          },
        ]}
      />,
    );
    const section = screen.getByRole('region', { name: 'Last scans' });
    const items = within(section).getAllByRole('listitem');
    expect(items[0]?.querySelector('.lq-scan-last-shape[data-tone="ok"]')).toBeTruthy();
    expect(items[1]?.querySelector('.lq-scan-last-shape[data-tone="problem"]')).toBeTruthy();
  });

  it('#546 TC1 lists two last scans that share a code and instant when their keys differ', () => {
    wrap(
      <ScanResult
        tone="ok"
        word="OK"
        detail="Accepted."
        lastScans={[
          {
            key: 'first',
            code: 'PK-9',
            word: 'OK',
            tone: 'ok',
            at: '2026-12-16T08:00:00.000Z',
          },
          {
            key: 'second',
            code: 'PK-9',
            word: 'OK',
            tone: 'ok',
            at: '2026-12-16T08:00:00.000Z',
          },
        ]}
      />,
    );
    const section = screen.getByRole('region', { name: 'Last scans' });
    expect(within(section).getAllByRole('listitem')).toHaveLength(2);
  });
});
