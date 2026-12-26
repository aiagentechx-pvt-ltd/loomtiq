// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import type { HeldStop } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import type { PurchasingReceivingApi } from './purchasing-read-api';
import {
  createPurchasingReceivingSample,
  receivingSampleIds,
  receivingSamplePeople,
} from './purchasing-receiving-sample';
import { useWaitingFigures, WaitingPanel } from './waiting-panel';

afterEach(cleanup);

const papersMissing: HeldStop = {
  gateStopId: '0199b2a0-7c31-7abc-8def-310000000001',
  reasonCode: 'papers_missing',
  reasonLabel: 'Papers missing',
  stoppedAt: '2026-12-01T06:18:00.000Z',
  heldSeconds: 2520,
};

const heldLine = 'Held at the gate for 42 min: Papers missing';
const CONFIRMED_RECEIPT_ID = '0199b2a0-7c31-7abc-8def-120000000001';

function apiWithStop(heldStop: HeldStop | null): MemoryPurchasingApi {
  const sample = createPurchasingReceivingSample();
  if (sample.waitingStatus) {
    sample.waitingStatus = { ...sample.waitingStatus, heldStop };
  }
  return new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id, sample });
}

/** The api after confirm: its receipt has a recorded waiting charge. */
function confirmedApi(heldStop: HeldStop | null): MemoryPurchasingApi {
  const api = apiWithStop(heldStop);
  const { waitingCharge } = createPurchasingReceivingSample();
  vi.spyOn(api, 'goodsReceipt').mockResolvedValue({ waitingCharge } as Awaited<
    ReturnType<PurchasingReceivingApi['goodsReceipt']>
  >);
  return api;
}

function Panel(props: { api: PurchasingReceivingApi; confirmedReceiptId: string | null }) {
  const figures = useWaitingFigures({
    ...props,
    expectedReceiptId: receivingSampleIds.expectedReceipt,
  });
  return createElement(WaitingPanel, { figures });
}

function renderPanel(
  api: PurchasingReceivingApi,
  confirmedReceiptId: string | null = null,
  colorScheme: 'light' | 'dark' = 'light',
) {
  return render(
    createElement(UiKitProvider, {
      timeZone: 'UTC',
      colorScheme,
      children: createElement(Panel, { api, confirmedReceiptId }),
    }),
  );
}

async function figureTexts(): Promise<(string | null)[]> {
  await screen.findByRole('region', { name: 'Waiting' });
  return screen.getAllByRole('group').map((figure) => figure.textContent);
}

describe('time held on the waiting panel', () => {
  it('#2014 TC1 shows the time held and its reason beside the waiting time', async () => {
    renderPanel(apiWithStop(papersMissing));

    expect(await screen.findByText(heldLine)).not.toBeNull();
    expect(screen.getByRole('group', { name: 'Waited (hours:minutes)' })).not.toBeNull();
  });

  it('#2014 TC2 keeps the time held beside the recorded charge', async () => {
    renderPanel(confirmedApi(papersMissing), CONFIRMED_RECEIPT_ID);

    expect(await screen.findByText(heldLine)).not.toBeNull();
    expect(screen.getByRole('group', { name: 'Recorded waiting charge' })).not.toBeNull();
  });

  it('#2014 TC3 shows the charge alone when the time held cannot be read', async () => {
    const api = confirmedApi(papersMissing);
    vi.spyOn(api, 'waitingStatus').mockRejectedValue(new Error('offline'));
    renderPanel(api, CONFIRMED_RECEIPT_ID);

    expect(await screen.findByRole('group', { name: 'Recorded waiting charge' })).not.toBeNull();
    expect(screen.queryByText(/^Held at the gate/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('#2014 TC4 shows no line for a vehicle that was let in at once', async () => {
    renderPanel(apiWithStop(null));
    await screen.findByRole('region', { name: 'Waiting' });

    expect(screen.queryByText(/^Held at the gate/)).toBeNull();
  });

  it('#2014 TC5 shows the code of a reason that has no words', async () => {
    renderPanel(apiWithStop({ ...papersMissing, reasonLabel: null }));

    expect(await screen.findByText('Held at the gate for 42 min: papers_missing')).not.toBeNull();
  });

  it('#2014 TC6 says hours and minutes for a long hold', async () => {
    renderPanel(apiWithStop({ ...papersMissing, heldSeconds: 11_100 }));

    expect(
      await screen.findByText('Held at the gate for 3 h 5 min: Papers missing'),
    ).not.toBeNull();
  });

  it('#2014 TC7 changes neither the waiting time nor the charge', async () => {
    const without = renderPanel(apiWithStop(null));
    const figuresWithout = await figureTexts();
    without.unmount();
    renderPanel(apiWithStop(papersMissing));

    expect(await figureTexts()).toEqual(figuresWithout);
  });

  it.each(['light', 'dark'] as const)('#2014 TC8 has no axe violations in %s', async (scheme) => {
    const { container } = renderPanel(apiWithStop(papersMissing), null, scheme);
    await screen.findByText(heldLine);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
