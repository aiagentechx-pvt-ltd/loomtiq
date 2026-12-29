import { describe, expect, it, vi } from 'vitest';
import type { StockLine, StockPage, StockQuery } from '@loomtiq/contracts';
import { noStockFilters } from './stock-filters';
import { readStockForExport, stockExportCsv, stockExportLimit } from './stock-export';
import type { StateLabels } from './state-chip';

const sampleId = '0199b2a0-7c31-7abc-8def-000000000001';

function line(index: number, name = `Item ${String(index)}`): StockLine {
  return {
    stockKeyId: `0199b2a0-7c31-7abc-8def-${String(index).padStart(12, '0')}`,
    item: { id: sampleId, code: `ITEM-${String(index)}`, name },
    variant: null,
    location: { id: sampleId, code: 'BIN-1', type: 'storage', path: 'BIN-1' },
    status: 'available',
    statusReason: null,
    stateKey: 'available',
    segment: null,
    onHand: { value: '1.500', unit: 'NAR' },
    reserved: { value: '0', unit: 'NAR' },
    availableToPromise: { value: '1.500', unit: 'NAR' },
    lot: null,
    handlingUnit: null,
    lastMovementAt: '2026-12-02T10:00:00.000Z',
  };
}

function pagedStock(total: number, pageSize: number) {
  const rows = Array.from({ length: total }, (_, index) => line(index + 1));
  return vi.fn(async (query: StockQuery): Promise<StockPage> => {
    const start = query.pageToken === undefined ? 0 : Number(query.pageToken);
    const size = pageSize;
    const page = rows.slice(start, start + size);
    const next = start + page.length;
    return { rows: page, nextPageToken: next < rows.length ? String(next) : null };
  });
}

const words = (key: string) => key;
const labels: StateLabels = new Map([
  ['available', { key: 'available', label: 'Available', tone: 'teal', order: 0 }],
]);

describe('stock export', () => {
  it('#1835 TC1 exports every matching line', async () => {
    const stock = pagedStock(300, 50);
    const read = await readStockForExport({ stock }, noStockFilters);

    expect(read.kind).toBe('ready');
    if (read.kind !== 'ready') {
      return;
    }
    expect(read.lines).toHaveLength(300);
    expect(stock.mock.calls.length).toBeGreaterThan(1);
    const csv = stockExportCsv(words, read.lines, labels);
    expect(csv).toContain('Available');
    expect(csv).not.toContain(',available,');
    expect(csv.split('\r\n').filter((row) => row !== '')).toHaveLength(301);
  });

  it('#1835 TC2 stops above 10,000 lines', async () => {
    const stock = pagedStock(stockExportLimit + 1, 500);
    const read = await readStockForExport({ stock }, noStockFilters);

    expect(read).toEqual({ kind: 'overLimit' });
    expect(stock).toHaveBeenCalledTimes(20);
  });

  it('#1835 TC3 never writes a formula', () => {
    const csv = stockExportCsv(words, [line(1, '=SUM(A1)')], labels);

    expect(csv).toContain("'=SUM(A1)");
    expect(csv).not.toMatch(/(^|,)=SUM/m);
  });
});
