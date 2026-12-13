import { cleanup, render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import type { DocumentHistoryRow, PurchaseOrderDetail } from '@loomtiq/contracts';
import {
  MemoryDocumentHistoryApi,
  PurchaseOrderDetailScreen,
  receivingSampleIds,
  type PurchasingReceivingApi,
} from '@loomtiq/purchasing/ui';
import { UiKitProvider, type UiKitProviderProps } from '@loomtiq/ui/shell';

afterEach(() => {
  cleanup();
});

const orderId = receivingSampleIds.purchaseOrder;
const lineId = receivingSampleIds.purchaseOrderLine;
const leakBranchCode = 'LEAK-BRANCH-99';
const leakPersonName = 'Leak Event Person';
const leakReason = 'leak-event-reason-xyz';

function detailOrder(overrides: Partial<PurchaseOrderDetail> = {}): PurchaseOrderDetail {
  return {
    id: orderId,
    number: 'PO-55171',
    revision: 1,
    version: 1,
    supplier: {
      id: receivingSampleIds.supplier,
      code: 'SUP-001',
      name: 'First Supplier',
    },
    orderDate: '2026-11-01',
    status: 'confirmed',
    receiptProgress: 'partly_received',
    lineCount: 1,
    branch: { id: receivingSampleIds.branch, code: leakBranchCode },
    currency: null,
    note: null,
    source: { systemKey: 'oms', externalId: '4500001' },
    lines: [
      {
        lineId,
        lineNumber: 10,
        item: { id: receivingSampleIds.item, code: 'ITEM-001', name: 'Sample item' },
        variant: null,
        orderedQuantity: { value: '2800.500', unit: 'MTR' },
        receivedQuantity: { value: '400.125', unit: 'MTR' },
        openQuantity: { value: '2400.375', unit: 'MTR' },
        expectedDate: '2026-12-04',
        unitPrice: null,
        status: 'open',
        note: null,
      },
    ],
    events: [
      {
        kind: 'confirmed',
        revision: 1,
        occurredAt: '2026-11-02T10:00:00.000Z',
        by: { id: receivingSampleIds.counter, name: leakPersonName },
        reason: leakReason,
      },
    ],
    ...overrides,
  };
}

function apiOf(order: PurchaseOrderDetail | null): Pick<PurchasingReceivingApi, 'purchaseOrder'> {
  return {
    purchaseOrder: (id) => Promise.resolve(id === orderId ? structuredClone(order) : null),
  };
}

function renderDetail(
  api: Pick<PurchasingReceivingApi, 'purchaseOrder'>,
  options: {
    colorScheme?: UiKitProviderProps['colorScheme'];
    historyApi?: MemoryDocumentHistoryApi;
  } = {},
) {
  return render(
    <UiKitProvider timeZone="UTC" colorScheme={options.colorScheme ?? 'light'}>
      <PurchaseOrderDetailScreen
        api={api}
        purchaseOrderId={orderId}
        historyApi={options.historyApi}
      />
    </UiKitProvider>,
  );
}

async function waitReady() {
  expect(await screen.findByRole('heading', { name: /Purchase order · PO-/ })).toBeInTheDocument();
}

describe('purchase order detail screen', () => {
  it('#293 TC1 shows the source and exact quantities', async () => {
    renderDetail(apiOf(detailOrder()));
    await waitReady();

    expect(screen.getByText('oms · 4500001')).toBeInTheDocument();
    const table = screen.getByRole('table', { name: 'Lines' });
    expect(within(table).getByText('2800.500 m')).toBeInTheDocument();
    expect(within(table).getByText('400.125 m')).toBeInTheDocument();
    expect(within(table).getByText('2400.375 m')).toBeInTheDocument();
  });

  it('#293 TC2 shows neither branch code nor events while the server fills them wrongly', async () => {
    renderDetail(apiOf(detailOrder()));
    await waitReady();

    expect(screen.queryByText(leakBranchCode)).not.toBeInTheDocument();
    expect(screen.queryByText(leakPersonName)).not.toBeInTheDocument();
    expect(screen.queryByText(leakReason)).not.toBeInTheDocument();
    expect(screen.queryByText('2026-11-02T10:00:00.000Z')).not.toBeInTheDocument();
  });

  it('INS-T08 TC1 lists the changes of the order with catalogue labels and hides the supplier id', async () => {
    const historyRow = (id: string, fieldName: string, after: string): DocumentHistoryRow => ({
      id: `0199b2a0-7c31-7abc-8def-0000000001${id}`,
      changeSetId: '0199b2a0-7c31-7abc-8def-000000000190',
      occurredAt: '2026-11-02T10:00:00.000000Z',
      actorType: 'user',
      actorLabel: 'First Clerk',
      action: 'update',
      fieldName,
      before: null,
      after,
    });
    const supplierId = 'supplier-id-text-9f3';
    renderDetail(apiOf(detailOrder()), {
      historyApi: new MemoryDocumentHistoryApi({
        [orderId]: [
          historyRow('01', 'supplier_id', supplierId),
          historyRow('02', 'status', 'confirmed'),
          historyRow('03', 'unaudited_note', 'kept as typed'),
        ],
      }),
    });
    await waitReady();

    const history = await screen.findByRole('table', { name: 'History' });
    expect(screen.getByRole('heading', { name: 'Purchase order history' })).toBeInTheDocument();
    const supplierRow = within(history).getByRole('row', { name: /Supplier/ });
    expect(within(supplierRow).getByText('Changed')).toBeInTheDocument();
    expect(within(history).getByText('Status')).toBeInTheDocument();
    expect(within(history).getByText('confirmed')).toBeInTheDocument();
    expect(within(history).getByText('unaudited_note')).toBeInTheDocument();
    expect(screen.queryByText(supplierId)).not.toBeInTheDocument();
  });

  it.each(['light', 'dark'] as const)('#293 TC3 has no axe violations in %s', async (scheme) => {
    const { container } = renderDetail(apiOf(detailOrder()), { colorScheme: scheme });
    await waitReady();
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
