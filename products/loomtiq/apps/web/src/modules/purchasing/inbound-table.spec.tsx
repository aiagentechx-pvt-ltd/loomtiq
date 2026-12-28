import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { inboundBoardPageSchema, type InboundBoardRow } from '@loomtiq/contracts';
import { InboundTable, type InboundTableProps } from '@loomtiq/purchasing/ui';
import { UiKitProvider } from '@loomtiq/ui/shell';

afterEach(cleanup);

const baseRow: InboundBoardRow = {
  expectedReceiptId: '0199b2a0-7c31-7abc-8def-010000000001',
  expectedReceiptNumber: 'ER-0001',
  goodsReceiptId: null,
  goodsReceiptNumber: null,
  supplier: { id: '0199b2a0-7c31-7abc-8def-030000000001', code: 'SUP-001', name: 'First Supplier' },
  expectedArrivalDate: '2026-12-09',
  supplierDocumentRef: null,
  vehicleRef: null,
  lineCount: 1,
  declaredUnitCount: 0,
  purchaseOrderNumbers: ['PO-0001'],
  packageCounts: [],
  receivingStartedAt: null,
  arrivedAt: null,
  confirmedAt: null,
  discrepancyCount: 0,
  isLate: false,
  stage: 'expected',
  stillExpectedLineCount: 0,
  stillExpectedPackageCount: 0,
  stillExpectedSince: null,
  gateStop: null,
};

/** A row of its own: its own receipt id and number, so a table of them has no duplicate keys. */
function rowOf(position: number, overrides: Partial<InboundBoardRow> = {}): InboundBoardRow {
  const suffix = String(position).padStart(4, '0');
  return {
    ...baseRow,
    expectedReceiptId: `0199b2a0-7c31-7abc-8def-01000000${suffix}`,
    expectedReceiptNumber: `ER-${suffix}`,
    ...overrides,
  };
}

function renderTable(rows: readonly InboundBoardRow[], handlers: Partial<InboundTableProps> = {}) {
  return render(
    <UiKitProvider timeZone="Asia/Kolkata" colorScheme="light">
      <InboundTable rows={rows} onOpenRow={vi.fn()} {...handlers} />
    </UiKitProvider>,
  );
}

function firstBodyRow(): HTMLElement {
  const row = screen.getAllByRole('row')[1];
  if (row === undefined) {
    throw new Error('The table has no body row.');
  }
  return row;
}

describe('inbound table', () => {
  it('#747 TC1 shows the ten columns in the mockup order', () => {
    renderTable([baseRow]);
    const headers = screen.getAllByRole('columnheader').map((header) => header.textContent);
    expect(headers).toEqual([
      'Expected receipt',
      'Supplier',
      'Purchase order',
      'Category',
      'Packages',
      'ETA / arrived',
      'Stage',
      'Inspection',
      'Connected system',
      'Row actions',
    ]);
  });

  it('#747 TC2 makes the receipt number a link with the goods receipt under it', async () => {
    const onOpenRow = vi.fn();
    const row = {
      ...baseRow,
      goodsReceiptId: '0199b2a0-7c31-7abc-8def-020000000001',
      goodsReceiptNumber: 'GRN-0001',
    };
    renderTable([row], { onOpenRow });
    const cell = within(firstBodyRow()).getAllByRole('cell')[0];
    if (cell === undefined) {
      throw new Error('The row has no cells.');
    }
    expect(cell.textContent).toBe('ER-0001GRN-0001');
    await userEvent.click(within(cell).getByRole('button', { name: 'ER-0001' }));
    expect(onOpenRow).toHaveBeenCalledWith(row);
  });

  it('#747 TC3 puts the supplier document under the purchase orders', () => {
    renderTable([{ ...baseRow, supplierDocumentRef: 'DOC-0001' }]);
    const cell = within(firstBodyRow()).getAllByRole('cell')[2];
    expect(cell?.textContent).toBe('PO-0001DOC-0001');
  });

  it('#747 TC4 says Arrived, Confirmed or ETA in the branch zone, with Late and the vehicle', () => {
    renderTable([
      rowOf(1, { arrivedAt: '2026-12-01T20:00:00.000Z', vehicleRef: 'VEH-1', stage: 'unloading' }),
      rowOf(2, {
        arrivedAt: '2026-12-01T20:00:00.000Z',
        confirmedAt: '2026-12-02T05:00:00.000Z',
        stage: 'confirmed',
      }),
      rowOf(3, { isLate: true }),
    ]);
    const cells = screen.getAllByRole('row').map((row) => within(row).queryAllByRole('cell')[5]);
    expect(cells[1]?.textContent).toBe('Arrived 2 Dec 2026, 01:30VEH-1');
    expect(cells[2]?.textContent).toBe('Confirmed 2 Dec 2026, 10:30');
    expect(cells[3]?.textContent).toBe('ETA 9 Dec 2026 Late');
  });

  it('#747 TC5 says how many discrepancies wait on a row in review', () => {
    renderTable([
      rowOf(1, { stage: 'in_review', discrepancyCount: 2 }),
      rowOf(2, { stage: 'in_review', discrepancyCount: 1 }),
      rowOf(3, { stage: 'in_review', discrepancyCount: 0 }),
    ]);
    const cells = screen.getAllByRole('row').map((row) => within(row).queryAllByRole('cell')[6]);
    expect(cells[1]?.textContent).toBe('In review · 2 discrepancies');
    expect(cells[2]?.textContent).toBe('In review · 1 discrepancy');
    expect(cells[3]?.textContent).toBe('In review');
  });

  it('#747 TC6 links Gate in, Open, Resolve and View by where the delivery is', async () => {
    const onGateIn = vi.fn();
    const onOpenRow = vi.fn();
    const expected = rowOf(1);
    const arrived = rowOf(2, { arrivedAt: '2026-12-01T07:00:00.000Z' });
    const inReview = rowOf(3, { stage: 'in_review' });
    const confirmed = rowOf(4, { stage: 'confirmed' });
    const unloading = rowOf(5, { stage: 'unloading', arrivedAt: null });
    renderTable([expected, arrived, inReview, confirmed, unloading], { onGateIn, onOpenRow });

    await userEvent.click(screen.getByRole('button', { name: 'Gate in ER-0001' }));
    await userEvent.click(screen.getByRole('button', { name: 'Open ER-0002' }));
    await userEvent.click(screen.getByRole('button', { name: 'Resolve ER-0003' }));
    await userEvent.click(screen.getByRole('button', { name: 'View ER-0004' }));
    await userEvent.click(screen.getByRole('button', { name: 'Open ER-0005' }));

    expect(onGateIn).toHaveBeenCalledTimes(1);
    expect(onGateIn).toHaveBeenCalledWith(expected.expectedReceiptId);
    expect(onOpenRow).toHaveBeenCalledTimes(4);
    expect(onOpenRow).toHaveBeenNthCalledWith(1, arrived);
    expect(onOpenRow).toHaveBeenNthCalledWith(2, inReview);
    expect(onOpenRow).toHaveBeenNthCalledWith(3, confirmed);
    expect(onOpenRow).toHaveBeenNthCalledWith(4, unloading);
  });

  it('#747 TC6 offers no Gate in without onGateIn', () => {
    renderTable([baseRow]);
    expect(screen.queryByRole('button', { name: /^Gate in/ })).toBeNull();
  });

  it('#747 TC7 keeps Print labels and Gate pass in the row menu', async () => {
    const onPrintLabels = vi.fn();
    const onOpenGatePass = vi.fn();
    renderTable([baseRow], { onPrintLabels, onOpenGatePass });

    await userEvent.click(screen.getByRole('button', { name: 'Row actions ER-0001' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Print labels' }));
    expect(onPrintLabels).toHaveBeenCalledWith(baseRow.expectedReceiptId);

    await userEvent.click(screen.getByRole('button', { name: 'Row actions ER-0001' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Gate pass' }));
    expect(onOpenGatePass).toHaveBeenCalledWith(baseRow.expectedReceiptId);
  });

  it('#747 TC8 shows a dash in Category, Inspection and Connected system, and says the reason once per column', () => {
    renderTable([rowOf(1), rowOf(2)]);
    for (const row of screen.getAllByRole('row').slice(1)) {
      const cells = within(row).getAllByRole('cell');
      expect(cells[3]?.textContent).toBe('—');
      expect(cells[7]?.textContent).toBe('—');
      expect(cells[8]?.textContent).toBe('—');
    }
    const reasons = ['Category', 'Inspection', 'Connected system'].map((name) =>
      screen.getByRole('columnheader', { name }).getAttribute('aria-describedby'),
    );
    expect(reasons.map((id) => document.getElementById(id ?? '')?.textContent)).toEqual([
      'Categories are not set up yet',
      'Inspection results are not shown here yet',
      'No connected system yet',
    ]);
    expect(screen.getAllByText('Categories are not set up yet')).toHaveLength(1);
  });

  describe('a delivery received in part', () => {
    const partReceived = rowOf(7, {
      stage: 'part_received',
      arrivedAt: '2026-12-13T07:00:00.000Z',
      stillExpectedLineCount: 2,
      stillExpectedPackageCount: 4,
      stillExpectedSince: '2026-12-14',
    });
    const stageText = () => within(firstBodyRow()).getAllByRole('cell')[6]?.textContent;
    const openMenu = () =>
      userEvent.click(screen.getByRole('button', { name: 'Row actions ER-0007' }));

    it('#2117 TC1 TC3 says so in words, with what is still expected and since when', () => {
      renderTable([partReceived]);

      expect(stageText()).toBe(
        'Part receivedStill expected: 4 packages in 2 lines, since 14 Dec 2026',
      );
    });

    it('#2117 TC1 has the tone of a delivery in review', () => {
      renderTable([partReceived, rowOf(8, { stage: 'in_review' })]);
      const chipClass = (word: string) =>
        screen.getByText(word).closest('.lq-status-chip')?.className;

      expect(chipClass('Part received')).toContain('warning');
      expect(chipClass('Part received')).toBe(chipClass('In review'));
    });

    it.each([
      [1, 1, 'Part receivedStill expected: 1 package in 1 line, since 14 Dec 2026'],
      [2, 0, 'Part receivedStill expected: 2 lines, since 14 Dec 2026'],
    ])(
      '#2117 TC3 counts %i lines and %i packages in words',
      (stillExpectedLineCount, stillExpectedPackageCount, text) => {
        renderTable([{ ...partReceived, stillExpectedLineCount, stillExpectedPackageCount }]);

        expect(stageText()).toBe(text);
      },
    );

    it('#2117 TC3 leaves the date out when it was not kept', () => {
      renderTable([{ ...partReceived, stillExpectedSince: null }]);

      expect(stageText()).toBe('Part receivedStill expected: 4 packages in 2 lines');
    });

    it('#2117 TC4 TC8 adds nothing to a delivery with nothing still expected', async () => {
      renderTable([rowOf(7, { stage: 'confirmed' })], {
        onGateIn: vi.fn(),
        onReceiveRest: vi.fn(),
        onCloseRest: vi.fn(),
        onPrintLabels: vi.fn(),
      });

      expect(stageText()).toBe('Confirmed');
      expect(screen.getByRole('button', { name: 'View ER-0007' })).toBeInTheDocument();
      await openMenu();
      const items = await screen.findAllByRole('menuitem');
      expect(items.map((item) => item.textContent)).toEqual(['Print labels']);
    });

    it('#2117 TC5 receives the rest from the main link', async () => {
      const onReceiveRest = vi.fn();
      renderTable([partReceived], { onReceiveRest });

      await userEvent.click(screen.getByRole('button', { name: 'Receive the rest ER-0007' }));

      expect(onReceiveRest).toHaveBeenCalledWith(partReceived.expectedReceiptId);
    });

    it('#2117 TC5 only opens the delivery when the page cannot receive the rest', () => {
      renderTable([partReceived]);

      expect(screen.getByRole('button', { name: 'View ER-0007' })).toBeInTheDocument();
    });

    it('#2117 TC6 TC7 closes the rest and lets the returning vehicle in from the row menu', async () => {
      const onCloseRest = vi.fn();
      const onGateIn = vi.fn();
      renderTable([partReceived], { onCloseRest, onGateIn });

      await openMenu();
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Close the rest' }));
      await openMenu();
      await userEvent.click(await screen.findByRole('menuitem', { name: 'Gate in' }));

      expect(onCloseRest).toHaveBeenCalledWith(partReceived.expectedReceiptId);
      expect(onGateIn).toHaveBeenCalledWith(partReceived.expectedReceiptId);
    });

    it('#2117 TC6 TC7 offers no Close the rest and no Gate in when the page passes no handler', async () => {
      renderTable([partReceived], { onPrintLabels: vi.fn() });

      await openMenu();

      const items = await screen.findAllByRole('menuitem');
      expect(items.map((item) => item.textContent)).toEqual(['Print labels']);
    });

    it('#2117 TC9 draws a row of an older server, which does not say what is still expected', () => {
      const {
        stillExpectedLineCount: _lines,
        stillExpectedPackageCount: _packages,
        stillExpectedSince: _since,
        ...olderRow
      } = partReceived;
      const [row] = inboundBoardPageSchema.parse({ rows: [olderRow], nextPageToken: null }).rows;
      if (!row) throw new Error('The page has no row.');

      renderTable([row]);

      expect(stageText()).toBe('Part received');
    });
  });

  it('#747 TC9 has no axe violations and its links name their receipt', async () => {
    const { container } = renderTable([rowOf(1), rowOf(2, { stage: 'in_review' })], {
      onGateIn: vi.fn(),
      onPrintLabels: vi.fn(),
    });
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
    expect(screen.getByRole('button', { name: 'Resolve ER-0002' })).toBeInTheDocument();
  });
});
