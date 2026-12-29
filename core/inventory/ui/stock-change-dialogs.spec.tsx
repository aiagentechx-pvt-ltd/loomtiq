// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { inventorySample } from './inventory-sample';
import { StockChangeDialogs } from './stock-change-dialogs';
import type { MoveWarning } from './move-stock-dialog';
import type { HoldReasonRead } from './use-hold-reasons';
import type { MoveWarningRead } from './use-move-warning';
import type { StockChanger } from './use-stock-change';

const firstLine = inventorySample.lines[1];
const secondLine = inventorySample.lines[2];
if (!firstLine || !secondLine) throw new Error('The sample has too few lines.');

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = ResizeObserverStub;

const holdReasons = {
  reasonList: { kind: 'ready', value: { reasons: [] } },
  wordsOf: (code: string) => code,
  retry: () => undefined,
} as unknown as HoldReasonRead;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function changerFor(line: typeof firstLine): StockChanger {
  return {
    opened: { action: 'move', stock: { line, unit: null } },
    open: () => undefined,
    close: () => undefined,
    outcome: null,
    dismissOutcome: () => undefined,
    isBusy: false,
    unanswered: null,
    offer: null,
    confirm: () => Promise.resolve(),
    sendAgain: () => Promise.resolve(),
    drop: () => undefined,
  };
}

function show(changer: StockChanger, moveWarning: MoveWarningRead) {
  return render(
    <UiKitProvider timeZone="UTC">
      <StockChangeDialogs
        changes={{
          findPlaces: () =>
            Promise.resolve({
              rows: [{ value: 'place-1', label: 'WH1/B/07' }],
              nextPageToken: null,
            }),
          moveWarning,
        }}
        changer={changer}
        holdReasons={holdReasons}
      />
    </UiKitProvider>,
  );
}

describe('the warning before a move', () => {
  it('#2141 TC7 ignores a warning that arrives for a line that is no longer open', async () => {
    let finishFirst: ((warning: MoveWarning) => void) | undefined;
    const moveWarning = ([stockKeyId]: readonly string[]) => {
      if (stockKeyId === firstLine.stockKeyId) {
        return new Promise<MoveWarning>((resolve) => {
          finishFirst = resolve;
        });
      }
      return Promise.resolve({ text: 'Second line warning', confirmAgain: true });
    };

    function Harness() {
      const [line, setLine] = useState(firstLine);
      return (
        <>
          <button type="button" onClick={() => setLine(secondLine)}>
            Open the other line
          </button>
          <StockChangeDialogs
            changes={{
              findPlaces: () =>
                Promise.resolve({
                  rows: [{ value: 'place-1', label: 'WH1/B/07' }],
                  nextPageToken: null,
                }),
              moveWarning,
            }}
            changer={changerFor(line)}
            holdReasons={holdReasons}
          />
        </>
      );
    }

    render(
      <UiKitProvider timeZone="UTC">
        <Harness />
      </UiKitProvider>,
    );
    expect(await screen.findByRole('dialog')).toBeTruthy();
    screen.getByRole('button', { name: 'Open the other line' }).click();
    expect(await screen.findByText('Second line warning')).toBeTruthy();
    finishFirst?.({ text: 'First line warning', confirmAgain: true });
    await waitFor(() => expect(screen.queryByText('First line warning')).toBeNull());
    expect(screen.getByText('Second line warning')).toBeTruthy();
  });

  it('#2141 TC8 lets Move on after the warning read stays open past the backstop', async () => {
    vi.useFakeTimers();
    show(changerFor(firstLine), () => new Promise(() => undefined));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    const dialog = screen.getByRole('dialog');
    const place = screen.getByRole('combobox', { name: 'Move to' });
    fireEvent.mouseDown(place);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(0);
    });
    fireEvent.click(screen.getByTitle('WH1/B/07'));
    expect(screen.getByRole('button', { name: 'Move' })).toHaveProperty('disabled', true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10000);
    });
    expect(screen.getByRole('button', { name: 'Move' })).toHaveProperty('disabled', false);
    expect(dialog).toBeTruthy();
  });
});
