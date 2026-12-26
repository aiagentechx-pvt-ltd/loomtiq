// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import type { HeldStop } from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { MemoryPurchasingApi } from './memory-purchasing-api';
import {
  createPurchasingReceivingSample,
  receivingSampleIds,
  receivingSamplePeople,
} from './purchasing-receiving-sample';
import { buildDraftCommand, linesFromExpected } from './receiving-draft';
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

type OpenPanel = { api: MemoryPurchasingApi; confirmedReceiptId: string | null };

function openReceipt(heldStop: HeldStop | null): OpenPanel {
  const sample = createPurchasingReceivingSample();
  if (sample.waitingStatus) {
    sample.waitingStatus = { ...sample.waitingStatus, heldStop };
  }
  const api = new MemoryPurchasingApi({ currentUserId: receivingSamplePeople.counter.id, sample });
  return { api, confirmedReceiptId: null };
}

/** Counts what was expected and confirms it, so the receipt has a recorded waiting charge. */
async function confirmedReceipt(heldStop: HeldStop | null): Promise<OpenPanel> {
  const { api } = openReceipt(heldStop);
  const { expectedReceipt, purchaseOrder } = createPurchasingReceivingSample();
  const draft = buildDraftCommand({
    lines: linesFromExpected(
      expectedReceipt,
      new Map([[purchaseOrder.id, purchaseOrder]]),
      receivingSampleIds.location,
    ),
    expected: expectedReceipt,
    goodsReceiptId: null,
    version: null,
    commandId: newCommandId(),
    invalidQuantity: 'Enter a valid counted quantity.',
    expiryBeforeManufacture: 'The expiry date is before the manufacture date.',
    photoFileIds: [],
    note: { text: '', error: null },
  });
  if ('error' in draft) throw new Error(draft.error);
  const saved = await api.saveGoodsReceiptDraft(draft);
  if (!saved.ok) throw new Error(saved.failure.message);
  const confirmed = await api.confirmGoodsReceipt({
    commandId: newCommandId(),
    businessDate: '2026-12-01',
    goodsReceiptId: saved.receipt.goodsReceiptId,
    expectedVersion: saved.receipt.version,
  });
  if (!confirmed.ok) throw new Error(confirmed.failure.message);
  return { api, confirmedReceiptId: saved.receipt.goodsReceiptId };
}

function Panel(props: OpenPanel) {
  const figures = useWaitingFigures({
    ...props,
    expectedReceiptId: receivingSampleIds.expectedReceipt,
  });
  return createElement(WaitingPanel, { figures });
}

function renderPanel(panel: OpenPanel, colorScheme: 'light' | 'dark' = 'light') {
  return render(
    createElement(UiKitProvider, {
      timeZone: 'UTC',
      colorScheme,
      children: createElement(Panel, panel),
    }),
  );
}

async function figureTexts(): Promise<(string | null)[]> {
  await screen.findByRole('region', { name: 'Waiting' });
  return screen.getAllByRole('group').map((figure) => figure.textContent);
}

describe('time held on the waiting panel', () => {
  it('#2014 TC1 shows the time held and its reason beside the waiting time', async () => {
    renderPanel(openReceipt(papersMissing));

    expect(await screen.findByText(heldLine)).not.toBeNull();
    expect(screen.getByRole('group', { name: 'Waited (hours:minutes)' })).not.toBeNull();
  });

  it('#2014 TC2 keeps the time held beside the recorded charge', async () => {
    renderPanel(await confirmedReceipt(papersMissing));

    expect(await screen.findByText(heldLine)).not.toBeNull();
    expect(screen.getByRole('group', { name: 'Recorded waiting charge' })).not.toBeNull();
  });

  it('#2014 TC3 shows the charge alone when the time held cannot be read', async () => {
    const panel = await confirmedReceipt(papersMissing);
    const { api } = panel;
    vi.spyOn(api, 'waitingStatus').mockRejectedValue(new Error('offline'));
    renderPanel(panel);

    expect(await screen.findByRole('group', { name: 'Recorded waiting charge' })).not.toBeNull();
    expect(screen.queryByText(/^Held at the gate/)).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('#2014 TC3 shows no time held of a later vehicle beside the charge', async () => {
    const panel = await confirmedReceipt(papersMissing);
    const { api } = panel;
    const page = await api.waitingStatus([receivingSampleIds.expectedReceipt]);
    vi.spyOn(api, 'waitingStatus').mockResolvedValue({
      rows: page.rows.map((row) => ({
        ...row,
        gateVisitId: '0199b2a0-7c31-7abc-8def-300000000099',
      })),
    });
    renderPanel(panel);

    await screen.findByRole('group', { name: 'Recorded waiting charge' });
    expect(screen.queryByText(/^Held at the gate/)).toBeNull();
  });

  it('#2014 TC4 shows no line for a vehicle that was let in at once', async () => {
    renderPanel(openReceipt(null));
    await screen.findByRole('region', { name: 'Waiting' });

    expect(screen.queryByText(/^Held at the gate/)).toBeNull();
  });

  it('#2014 TC5 shows the code of a reason that has no words', async () => {
    renderPanel(openReceipt({ ...papersMissing, reasonLabel: null }));

    expect(await screen.findByText('Held at the gate for 42 min: papers_missing')).not.toBeNull();
  });

  it('#2014 TC6 says hours and minutes for a long hold', async () => {
    renderPanel(openReceipt({ ...papersMissing, heldSeconds: 11_100 }));

    expect(
      await screen.findByText('Held at the gate for 3 h 5 min: Papers missing'),
    ).not.toBeNull();
  });

  it.each([
    { when: 'before confirm', receiptWith: openReceipt },
    { when: 'after confirm', receiptWith: confirmedReceipt },
  ])('#2014 TC7 changes neither the waiting time nor the charge $when', async ({ receiptWith }) => {
    const without = renderPanel(await receiptWith(null));
    const figuresWithout = await figureTexts();
    without.unmount();
    renderPanel(await receiptWith(papersMissing));

    expect(await figureTexts()).toEqual(figuresWithout);
  });

  it.each(['light', 'dark'] as const)('#2014 TC8 has no axe violations in %s', async (scheme) => {
    const { container } = renderPanel(openReceipt(papersMissing), scheme);
    await screen.findByText(heldLine);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
