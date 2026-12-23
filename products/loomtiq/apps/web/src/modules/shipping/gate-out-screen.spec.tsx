import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';
import { dispatchErrors } from '@loomtiq/contracts';
import {
  GateOutScreen,
  MemoryShippingApi,
  shippingSampleIds,
  shippingSamplePassCode,
  type ShippingApi,
} from '@loomtiq/shipping/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { CommandNotJudgedError, writeRefusal } from '@loomtiq/write/envelope';

afterEach(cleanup);

type GateOutApi = Pick<ShippingApi, 'lookupDispatch' | 'gateOut'>;

function renderScreen(api: GateOutApi) {
  render(
    <UiKitProvider timeZone="UTC" colorScheme="light">
      <GateOutScreen api={api} />
    </UiKitProvider>,
  );
}

const scanBox = () => screen.getByRole('textbox', { name: /Scan the gate pass/ });

async function scan(code: string) {
  await userEvent.type(scanBox(), `${code}{Enter}`);
}

function sampleApi(gateOut?: ShippingApi['gateOut']): GateOutApi {
  const memory = new MemoryShippingApi({ withSampleDispatches: true });
  return {
    lookupDispatch: (code) => memory.lookupDispatch(code),
    gateOut: gateOut ?? ((command) => memory.gateOut(command)),
  };
}

const confirmButton = () => screen.queryByRole('button', { name: /Confirm gate-out/ });

describe('gate-out screen', () => {
  it('FGD-T13 TC1 a scanned pass code shows the dispatch, and confirming sends gate-out and turns the card shipped', async () => {
    const memory = new MemoryShippingApi({ withSampleDispatches: true });
    const gateOut = vi.fn<ShippingApi['gateOut']>((command) => memory.gateOut(command));
    renderScreen({ lookupDispatch: (code) => memory.lookupDispatch(code), gateOut });

    await scan(shippingSamplePassCode);

    expect(await screen.findByRole('region', { name: 'Dispatch DSP-00001' })).toBeTruthy();
    for (const word of ['GP-00001', 'First Customer', 'TRK-7781', 'Rahul K', 'Ready']) {
      expect(screen.getByText(word)).toBeTruthy();
    }
    expect(screen.getByText('Units').nextElementSibling?.textContent).toBe('1');
    expect(screen.getByText('Lines').nextElementSibling?.textContent).toBe('1');

    await userEvent.click(await screen.findByRole('button', { name: /Confirm gate-out/ }));

    expect(await screen.findByText(/^Shipped at /)).toBeTruthy();
    expect(screen.getByText('Shipped')).toBeTruthy();
    expect(confirmButton()).toBeNull();
    expect(gateOut).toHaveBeenCalledTimes(1);
    expect(gateOut.mock.calls[0]?.[0]).toMatchObject({
      dispatchId: shippingSampleIds.readyDispatch,
      businessDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
      commandId: expect.any(String),
    });
  });

  it('FGD-T13 TC2 a dispatch that has gone through the gate says so and offers no button', async () => {
    renderScreen(sampleApi());

    await scan('DSP-00002');

    expect(await screen.findByText(/^Already through the gate at /)).toBeTruthy();
    expect(confirmButton()).toBeNull();
  });

  it('FGD-T13 TC2 a code no dispatch has says so and offers no button', async () => {
    renderScreen(sampleApi());

    await scan('GP-99999');

    expect(await screen.findByText('No dispatch has this pass or number')).toBeTruthy();
    expect(confirmButton()).toBeNull();
  });

  it.each([
    [
      dispatchErrors.dispatchStockGone,
      'Stock on this dispatch is no longer where it was taken from.',
    ],
    [dispatchErrors.dispatchUnitChanged, 'A unit on this dispatch has changed since it was made.'],
    [dispatchErrors.dispatchPlaceCounting, 'A stock count has frozen the place this stock is in.'],
  ])(
    'FGD-T13 TC3 a refusal %# shows its message and the card stays ready',
    async (error, words) => {
      renderScreen(sampleApi(() => Promise.resolve(writeRefusal(error, 'dispatchId'))));
      await scan('GP-00001');

      await userEvent.click(await screen.findByRole('button', { name: /Confirm gate-out/ }));

      expect(await screen.findByText(new RegExp(words))).toBeTruthy();
      expect(screen.getByText('Ready')).toBeTruthy();
      expect(confirmButton()).toBeTruthy();
    },
  );

  it('FGD-T13 TC4 a lost answer is sent again with the same command id and business date', async () => {
    const memory = new MemoryShippingApi({ withSampleDispatches: true });
    const gateOut = vi
      .fn<ShippingApi['gateOut']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation((command) => memory.gateOut(command));
    renderScreen({ lookupDispatch: (code) => memory.lookupDispatch(code), gateOut });
    await scan('GP-00001');

    await userEvent.click(await screen.findByRole('button', { name: /Confirm gate-out/ }));
    await screen.findByText(/Press again/);
    expect(scanBox().hasAttribute('disabled')).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: /Confirm gate-out/ }));

    expect(await screen.findByText(/^Shipped at /)).toBeTruthy();
    expect(gateOut).toHaveBeenCalledTimes(2);
    expect(gateOut.mock.calls[1]?.[0]).toEqual(gateOut.mock.calls[0]?.[0]);
  });

  it('FGD-T13 TC4 the scan box keeps focus after a lookup', async () => {
    renderScreen(sampleApi());

    await scan('GP-00001');
    await screen.findByRole('region', { name: 'Dispatch DSP-00001' });

    expect(document.activeElement).toBe(scanBox());
  });

  it('FGD-T13 TC4 a code typed without Enter stops gate-out', async () => {
    const gateOut = vi.fn<ShippingApi['gateOut']>();
    renderScreen(sampleApi(gateOut));
    await scan('GP-00001');
    await screen.findByRole('region', { name: 'Dispatch DSP-00001' });

    await userEvent.type(scanBox(), 'GP-0000');
    await userEvent.click(screen.getByRole('button', { name: /Confirm gate-out/ }));

    expect(
      await screen.findByText('Press Enter to scan GP-0000, or clear it, before gate-out.'),
    ).toBeTruthy();
    expect(gateOut).not.toHaveBeenCalled();
  });
  it('FGD-T13 TC4 after a gate-out the focus returns to the scan box', async () => {
    renderScreen(sampleApi());
    await scan('GP-00001');

    await userEvent.click(await screen.findByRole('button', { name: /Confirm gate-out/ }));
    await screen.findByText(/^Shipped at /);

    expect(document.activeElement).toBe(scanBox());
  });
});

/** A lookup whose answer the test releases when it chooses. */
function slowLookup(memory: MemoryShippingApi) {
  const waiting = new Map<string, () => void>();
  const lookupDispatch: ShippingApi['lookupDispatch'] = (code) =>
    new Promise((resolve) => {
      waiting.set(code, () => {
        resolve(memory.lookupDispatch(code));
      });
    });
  return { lookupDispatch, release: (code: string) => waiting.get(code)?.() };
}

describe('gate-out screen with slow lookups', () => {
  it('FGD-T13 TC4 a scan clears the card at once, and a late answer for it shows under no later card as shipped', async () => {
    const memory = new MemoryShippingApi({ withSampleDispatches: true });
    const gateOut = vi.fn<ShippingApi['gateOut']>((command) => memory.gateOut(command));
    renderScreen({
      lookupDispatch: (code) =>
        code === 'DSP-00002' ? new Promise(() => undefined) : memory.lookupDispatch(code),
      gateOut,
    });
    await scan('GP-00001');
    await screen.findByRole('region', { name: 'Dispatch DSP-00001' });

    await scan('DSP-00002');

    expect(screen.queryByRole('region', { name: /^Dispatch / })).toBeNull();
    expect(screen.queryByRole('button', { name: /Confirm gate-out/ })).toBeNull();
  });

  it('FGD-T13 TC4 the answer of an older scan is dropped when a newer scan has answered', async () => {
    const memory = new MemoryShippingApi({ withSampleDispatches: true });
    const lookups = slowLookup(memory);
    renderScreen({ lookupDispatch: lookups.lookupDispatch, gateOut: (c) => memory.gateOut(c) });
    await scan('GP-00001');
    await scan('DSP-00002');

    lookups.release('DSP-00002');
    expect(await screen.findByRole('region', { name: 'Dispatch DSP-00002' })).toBeTruthy();
    lookups.release('GP-00001');
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(screen.getByRole('region', { name: 'Dispatch DSP-00002' })).toBeTruthy();
    expect(screen.queryByRole('region', { name: 'Dispatch DSP-00001' })).toBeNull();
  });

  it('FGD-T13 TC4 a gate-out on its way locks the scan box, and the shipped instant stays with its dispatch', async () => {
    const memory = new MemoryShippingApi({ withSampleDispatches: true });
    let finish: () => void = () => undefined;
    const gateOut = vi.fn<ShippingApi['gateOut']>(
      (command) =>
        new Promise((resolve) => {
          finish = () => {
            resolve(memory.gateOut(command));
          };
        }),
    );
    renderScreen({ lookupDispatch: (code) => memory.lookupDispatch(code), gateOut });
    await scan('GP-00001');

    await userEvent.click(await screen.findByRole('button', { name: /Confirm gate-out/ }));
    expect(scanBox().hasAttribute('disabled')).toBe(true);
    finish();
    await screen.findByText(/^Shipped at /);
    await scan('DSP-00002');

    expect(await screen.findByText(/^Already through the gate at /)).toBeTruthy();
    expect(screen.queryByText(/^Shipped at /)).toBeNull();
    expect(gateOut).toHaveBeenCalledTimes(1);
  });
});

describe('gate-out screen parity', () => {
  it('FGD-PARITY TC5 a ready dispatch shows the verified banner with what the system checked, and a shipped one does not', async () => {
    renderScreen(sampleApi());

    await scan('GP-00001');
    expect(await screen.findByText('Gate pass GP-00001 verified')).toBeTruthy();
    expect(screen.getByText('Pass or number matched')).toBeTruthy();
    expect(screen.getByText('Ready for gate-out')).toBeTruthy();

    await scan('DSP-00002');
    await screen.findByText(/^Already through the gate at /);
    expect(screen.queryByText(/verified/)).toBeNull();
  });

  it('FGD-PARITY TC6 a failed lookup offers Try again, which looks the code up again', async () => {
    const memory = new MemoryShippingApi({ withSampleDispatches: true });
    const lookupDispatch = vi
      .fn<ShippingApi['lookupDispatch']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation((code) => memory.lookupDispatch(code));
    renderScreen({ lookupDispatch, gateOut: (command) => memory.gateOut(command) });

    await scan('GP-00001');
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('region', { name: 'Dispatch DSP-00001' })).toBeTruthy();
    expect(lookupDispatch).toHaveBeenCalledTimes(2);
  });

  it('FGD-PARITY TC7 a lost answer offers Try again that sends the same command', async () => {
    const memory = new MemoryShippingApi({ withSampleDispatches: true });
    const sentCommands: Parameters<ShippingApi['gateOut']>[0][] = [];
    renderScreen(
      sampleApi((command) => {
        sentCommands.push(command);
        return sentCommands.length === 1
          ? Promise.reject(new Error('offline'))
          : memory.gateOut(command);
      }),
    );
    await scan('GP-00001');
    await userEvent.click(await screen.findByRole('button', { name: /Confirm gate-out/ }));
    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByText(/^Shipped at /)).toBeTruthy();
    expect(sentCommands[1]).toEqual(sentCommands[0]);
  });

  it('FGD-PARITY TC7 a coded refusal has no Try again', async () => {
    renderScreen(
      sampleApi(() =>
        Promise.resolve(writeRefusal(dispatchErrors.dispatchStockGone, 'dispatchId')),
      ),
    );
    await scan('GP-00001');

    await userEvent.click(await screen.findByRole('button', { name: /Confirm gate-out/ }));

    await screen.findByRole('alert');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('#980 TC4 the pass of a cancelled dispatch is refused with its own words, and offers no gate-out', async () => {
    const memory = new MemoryShippingApi({ withSampleDispatches: true });
    await memory.cancelDispatch({
      commandId: '0199b2a0-7c31-7abc-8def-000000000097',
      businessDate: '2026-12-01',
      dispatchId: shippingSampleIds.readyDispatch,
      expectedVersion: 1,
      reason: 'Wrong customer',
    });
    renderScreen({
      lookupDispatch: (code) => memory.lookupDispatch(code),
      gateOut: (command) => memory.gateOut(command),
    });

    await scan(shippingSamplePassCode);

    expect(await screen.findByText(/This dispatch was cancelled/)).toBeTruthy();
    expect(screen.getByText('Cancelled')).toBeTruthy();
    expect(confirmButton()).toBeNull();
    expect(screen.queryByText('Ready for gate-out')).toBeNull();
  });

  it('#980 TC4 a dispatch cancelled while its card is on show is refused at confirm, in the same words', async () => {
    renderScreen(
      sampleApi(() =>
        Promise.resolve(writeRefusal(dispatchErrors.dispatchCancelled, 'dispatchId')),
      ),
    );
    await scan('GP-00001');

    await userEvent.click(await screen.findByRole('button', { name: /Confirm gate-out/ }));

    expect(await screen.findByText(/This dispatch was cancelled/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});

describe('gate-out screen layout', () => {
  let scrollIntoView: MockInstance<Element['scrollIntoView']>;
  beforeEach(() => {
    scrollIntoView = vi.spyOn(Element.prototype, 'scrollIntoView');
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  /** The alert precedes the scan box and the page has scrolled to it. */
  function expectShownOnTop(alert: HTMLElement) {
    expect(alert.compareDocumentPosition(scanBox())).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    const isScrolledTo = scrollIntoView.mock.contexts.some(
      (shown) => shown instanceof Element && shown.contains(alert),
    );
    expect(isScrolledTo).toBe(true);
  }

  const offline = () => Promise.reject(new Error('offline'));

  it('#464 TC1 a failed gate-out is told above the scan box and brought into view, and focus stays where it was', async () => {
    renderScreen(sampleApi(offline));
    await scan('GP-00001');
    const confirm = await screen.findByRole('button', { name: /Confirm gate-out/ });

    await userEvent.click(confirm);
    const alert = await screen.findByRole('alert');

    expectShownOnTop(alert);
    expect(document.activeElement).toBe(confirm);
  });

  it('#464 TC2 the same failure a second time is announced again, and focus stays on Try again', async () => {
    renderScreen(sampleApi(offline));
    await scan('GP-00001');
    await userEvent.click(await screen.findByRole('button', { name: /Confirm gate-out/ }));
    const firstWords = await screen.findByText(/Press again/);
    const retry = screen.getByRole('button', { name: 'Try again' });
    scrollIntoView.mockClear();

    await userEvent.click(retry);

    // A screen reader speaks an alert again only when its words are added anew.
    await vi.waitFor(() => expect(screen.getByText(/Press again/)).not.toBe(firstWords));
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(retry);
  });

  it('#464 TC3 a failed lookup is told above the scan box', async () => {
    renderScreen({ lookupDispatch: offline, gateOut: vi.fn<ShippingApi['gateOut']>() });

    await scan('GP-00001');

    expectShownOnTop(await screen.findByRole('alert'));
  });

  it('#464 TC3 a code no dispatch has is told above the scan box', async () => {
    renderScreen(sampleApi());

    await scan('GP-99999');

    expectShownOnTop(await screen.findByRole('alert'));
  });

  it('#464 TC4 the verified banner names the customer, the vehicle and the units', async () => {
    renderScreen(sampleApi());

    await scan('GP-00001');

    expect(await screen.findByText('First Customer · TRK-7781 · Units: 1')).toBeTruthy();
  });

  it('#464 TC5 the card shows where the goods go and the delivery note', async () => {
    renderScreen(sampleApi());

    await scan('GP-00001');

    await screen.findByRole('region', { name: 'Dispatch DSP-00001' });
    expect(screen.getByText('Destination').nextElementSibling?.textContent).toBe('Port');
    expect(screen.getByText('Delivery note').nextElementSibling?.textContent).toBe('DN-1140');
  });

  it('#464 TC6 Try again pressed twice while the first press is on its way sends one command', async () => {
    const gateOut = vi
      .fn<ShippingApi['gateOut']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(() => new Promise(() => undefined));
    renderScreen(sampleApi(gateOut));
    await scan('GP-00001');
    await userEvent.click(await screen.findByRole('button', { name: /Confirm gate-out/ }));
    const retry = await screen.findByRole('button', { name: 'Try again' });

    await userEvent.click(retry);
    await userEvent.click(retry);

    expect(gateOut).toHaveBeenCalledTimes(2);
  });

  it('#464 TC7 when Try again goes away after a refusal, the scan box takes the focus', async () => {
    const gateOut = vi
      .fn<ShippingApi['gateOut']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValue(writeRefusal(dispatchErrors.dispatchAlreadyShipped, 'dispatchId'));
    renderScreen(sampleApi(gateOut));
    await scan('GP-00001');
    await userEvent.click(await screen.findByRole('button', { name: /Confirm gate-out/ }));

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    await screen.findByText('This dispatch has already gone through the gate.');
    expect(document.activeElement).toBe(scanBox());
  });

  it('#464 TC7 when Try again goes away because the gate-out was already saved, the scan box takes the focus', async () => {
    const gateOut = vi
      .fn<ShippingApi['gateOut']>()
      .mockRejectedValueOnce(new Error('offline'))
      .mockRejectedValue(new CommandNotJudgedError(409, 'already saved', 'alreadySaved'));
    renderScreen(sampleApi(gateOut));
    await scan('GP-00001');
    await userEvent.click(await screen.findByRole('button', { name: /Confirm gate-out/ }));
    const retry = await screen.findByRole('button', { name: 'Try again' });

    await userEvent.click(retry);

    await vi.waitFor(() => expect(retry.isConnected).toBe(false));
    expect(document.activeElement).toBe(scanBox());
  });

  it('#464 TC7 looking a code up again puts the focus in the scan box', async () => {
    renderScreen({ lookupDispatch: offline, gateOut: vi.fn<ShippingApi['gateOut']>() });
    await scan('GP-00001');

    await userEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    await screen.findByRole('alert');
    expect(document.activeElement).toBe(scanBox());
  });
});
