import { act, cleanup, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import {
  InventoryCommandFailure,
  MemoryStockCountApi,
  StockCountScreen,
  stockCountSample,
  stockCountSampleId,
  useRecordCounts,
  countEntryPageSize,
  countReviewPageSize,
  stockCountCancelReasons,
} from '@loomtiq/inventory/ui';
import type { StockCountReview, StockCountSheet } from '@loomtiq/contracts';
import { inventoryCommandLimits } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import { CommandNotJudgedError } from '@loomtiq/write/envelope';
import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(cleanup);

const [counting, review] = stockCountSample.counts;
const countingId = counting?.stockCountId ?? '';
const reviewId = review?.stockCountId ?? '';
const postedId = stockCountSampleId('count', 3);

function renderCount(
  api: MemoryStockCountApi,
  props: Partial<{
    stockCountId: string;
    canRecord: boolean;
    canReview: boolean;
    canCancel: boolean;
    movementHref: (movementId: string) => string;
  }> = {},
) {
  const movementHref = props.movementHref;
  return render(
    <UiKitProvider>
      <StockCountScreen
        api={api}
        stockCountId={props.stockCountId ?? countingId}
        canRecord={props.canRecord ?? true}
        canReview={props.canReview ?? false}
        canCancel={props.canCancel ?? false}
        listHref="/inventory/counts"
        {...(movementHref === undefined ? {} : { movementHref })}
      />
    </UiKitProvider>,
  );
}

async function countTable() {
  return screen.findByRole('table', { name: 'Count lines' });
}

const saveButton = () => screen.getByRole('button', { name: /Save/ });

async function lineRow(item: string) {
  const table = await countTable();
  const row = within(table)
    .getAllByRole('row')
    .find((candidate) => candidate.textContent?.includes(item));
  if (!row) {
    throw new Error(`No count line holds ${item}.`);
  }
  return row;
}

function sheetWithLines(lineCount: number): StockCountSheet {
  const template = counting?.lines[0];
  if (template === undefined || counting === undefined) {
    throw new Error('The sample has no counting sheet to copy.');
  }
  const lines = Array.from({ length: lineCount }, (_, index) => ({
    ...template,
    countLineId: stockCountSampleId('line', index + 1),
    lineNo: index + 1,
    item: { ...template.item, code: `item_${index + 1}`, name: `Item ${index + 1}` },
    counted: null,
    expected: counting.blind ? null : template.expected,
  }));
  return {
    ...counting,
    lineCount,
    countedLineCount: 0,
    lines,
  };
}

describe('StockCountScreen', () => {
  it('CNT-T10 TC1 hides the expected quantity on a blind count', async () => {
    renderCount(new MemoryStockCountApi());
    const table = await countTable();
    expect(within(table).queryByRole('columnheader', { name: 'Expected' })).toBeNull();
    expect(screen.getByText('Blind count')).toBeInTheDocument();
    const row = await lineRow('item_a');
    expect(within(row).queryByText('10 PCE')).toBeNull();
  });

  it('CNT-T10 TC2 sends only changed lines on save and reuses the command id on retry', async () => {
    const api = new MemoryStockCountApi();
    const record = vi.spyOn(api, 'record');
    record.mockRejectedValueOnce(new Error('offline'));
    renderCount(api);

    const itemA = await lineRow('item_a');
    const itemB = await lineRow('item_b');
    await userEvent.clear(within(itemA).getByRole('textbox'));
    await userEvent.type(within(itemA).getByRole('textbox'), '9');
    await userEvent.clear(within(itemB).getByRole('textbox'));
    await userEvent.type(within(itemB).getByRole('textbox'), '2');

    await userEvent.click(saveButton());
    expect(
      await screen.findByText('The result is not known. Press again: sending it again is safe.'),
    ).toBeInTheDocument();
    await userEvent.click(saveButton());

    expect(record).toHaveBeenCalledTimes(2);
    expect(record.mock.calls[0]?.[0].commandId).toBe(record.mock.calls[1]?.[0].commandId);
    const lines = record.mock.calls[1]?.[0].lines ?? [];
    expect(lines).toHaveLength(2);
    expect(lines.map((line) => line.counted.value).sort()).toEqual(['2', '9']);
  });

  it('CNT-T10 TC3 disables finish while a line is uncounted, then sends the version when all are counted', async () => {
    const api = new MemoryStockCountApi();
    const record = vi.spyOn(api, 'record');
    const finish = vi.spyOn(api, 'finish');
    renderCount(api);
    await countTable();

    const finishButton = screen.getByRole('button', { name: /Finish counting — 1 line left/ });
    expect(finishButton).toBeDisabled();

    const itemA = await lineRow('item_a');
    await userEvent.clear(within(itemA).getByRole('textbox'));
    await userEvent.type(within(itemA).getByRole('textbox'), '10');
    await userEvent.click(saveButton());

    const ready = await screen.findByRole('button', { name: 'Finish counting' });
    await userEvent.click(ready);
    expect(finish).toHaveBeenCalledTimes(1);
    const recordVersion = (await record.mock.results[0]?.value)?.version;
    expect(finish.mock.calls[0]?.[0].expectedVersion).toBe(recordVersion);
    expect(await screen.findByText('Waiting for review')).toBeInTheDocument();
  });

  it('CNT-T10 TC4 keeps inputs read-only without record permission or in review', async () => {
    const api = new MemoryStockCountApi();
    renderCount(api, { canRecord: false });
    const readOnly = await lineRow('item_a');
    expect(within(readOnly).queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();

    cleanup();
    renderCount(api, { stockCountId: reviewId, canRecord: true });
    const reviewRow = await lineRow('item_a');
    expect(within(reviewRow).queryByRole('textbox')).toBeNull();
    expect(screen.getByText('Waiting for review')).toBeInTheDocument();
  });

  it('CNT-T10 TC5 shows at most one page of lines and saves large changes in groups of 500', async () => {
    const api = new MemoryStockCountApi();
    const large = sheetWithLines(5000);
    vi.spyOn(api, 'sheet').mockResolvedValue(large);

    renderCount(api);
    const table = await countTable();
    const bodyRows = within(table).getAllByRole('row').slice(1);
    expect(bodyRows.length).toBeLessThanOrEqual(countEntryPageSize);
    expect(bodyRows.length).toBe(countEntryPageSize);

    const sheet = sheetWithLines(1200);
    const onReload = vi.fn();
    const { result, unmount } = renderHook(() =>
      useRecordCounts({ api, sheet, canRecord: true, onSaved: onReload }),
    );
    for (const line of sheet.lines) {
      act(() => {
        result.current.setQuantity(line.countLineId, '1');
      });
    }
    const record = vi.spyOn(api, 'record');
    const saved = (command: Parameters<MemoryStockCountApi['record']>[0], version: number) =>
      Promise.resolve({
        commandId: command.commandId,
        stockCountId: sheet.stockCountId,
        lineCount: command.lines.length,
        version,
      });
    record
      .mockImplementationOnce((command) => saved(command, 2))
      .mockRejectedValueOnce(new Error('offline'));
    await act(async () => {
      await result.current.save();
    });
    expect(record).toHaveBeenCalledTimes(2);
    const firstId = record.mock.calls[0]?.[0].commandId ?? '';
    const secondId = record.mock.calls[1]?.[0].commandId ?? '';
    expect(firstId).not.toBe(secondId);
    record.mockImplementation((command) => saved(command, command.lines.length === 200 ? 4 : 3));
    await act(async () => {
      await result.current.save();
    });
    expect(record).toHaveBeenCalledTimes(5);
    expect(record.mock.calls[0]?.[0].lines.length).toBe(inventoryCommandLimits.linesMax);
    expect(record.mock.calls[1]?.[0].lines.length).toBe(inventoryCommandLimits.linesMax);
    expect(record.mock.calls[2]?.[0].commandId).toBe(firstId);
    expect(record.mock.calls[3]?.[0].commandId).toBe(secondId);
    expect(record.mock.calls[4]?.[0].lines.length).toBe(200);
    unmount();
  });

  it('CNT-T10 finish stays disabled while a counted quantity is unsaved', async () => {
    const api = new MemoryStockCountApi();
    renderCount(api);
    const itemA = await lineRow('item_a');
    await userEvent.clear(within(itemA).getByRole('textbox'));
    await userEvent.type(within(itemA).getByRole('textbox'), '10');
    await userEvent.click(saveButton());
    await screen.findByRole('button', { name: 'Finish counting' });
    const itemAfterSave = await lineRow('item_a');
    await userEvent.clear(within(itemAfterSave).getByRole('textbox'));
    await userEvent.type(within(itemAfterSave).getByRole('textbox'), '9');
    expect(screen.getByRole('button', { name: 'Finish counting' })).toBeDisabled();
  });

  it('CNT-T10 counted inputs stay locked while save is in flight', async () => {
    const api = new MemoryStockCountApi();
    let release: (() => void) | undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    vi.spyOn(api, 'record').mockImplementation((command) => {
      return gate.then(() =>
        Promise.resolve({
          commandId: command.commandId,
          stockCountId: command.stockCountId,
          lineCount: command.lines.length,
          version: 2,
        }),
      );
    });
    renderCount(api);
    const itemA = await lineRow('item_a');
    await userEvent.clear(within(itemA).getByRole('textbox'));
    await userEvent.type(within(itemA).getByRole('textbox'), '10');
    await userEvent.click(saveButton());

    const itemB = await lineRow('item_b');
    await waitFor(() => {
      expect(within(itemB).getByRole('textbox')).toBeDisabled();
    });
    release?.();
    await waitFor(() => {
      expect(within(itemB).getByRole('textbox')).not.toBeDisabled();
    });
  });

  it('CNT-T10 save uses a new command id when counted quantities change after a refusal', async () => {
    const api = new MemoryStockCountApi();
    const record = vi.spyOn(api, 'record');
    record.mockRejectedValueOnce(
      new InventoryCommandFailure({ code: 'WRITE-001', message: 'Server words.' }),
    );
    if (counting === undefined) {
      throw new Error('The sample has no counting sheet.');
    }
    const { result, unmount } = renderHook(() =>
      useRecordCounts({ api, sheet: counting, canRecord: true, onSaved: vi.fn() }),
    );
    act(() => {
      result.current.setQuantity(counting.lines[0].countLineId, '9');
      result.current.setQuantity(counting.lines[1].countLineId, '2');
    });
    await act(async () => {
      await result.current.save();
    });
    act(() => {
      result.current.setQuantity(counting.lines[0].countLineId, '8');
    });
    record.mockResolvedValueOnce({
      commandId: 'retry',
      stockCountId: counting.stockCountId,
      lineCount: 2,
      version: 2,
    });
    await act(async () => {
      await result.current.save();
    });
    const firstId = record.mock.calls[0]?.[0].commandId ?? '';
    const secondId = record.mock.calls[1]?.[0].commandId ?? '';
    expect(firstId).not.toBe(secondId);
    unmount();
  });

  describe('a save of more lines than one command takes', () => {
    const large = sheetWithLines(inventoryCommandLimits.linesMax + 1);
    const alreadySaved = new CommandNotJudgedError(409, 'Other body.', 'alreadySaved');

    function typeEveryLine() {
      const api = new MemoryStockCountApi();
      const record = vi.spyOn(api, 'record');
      const onSaved = vi.fn();
      const { result } = renderHook(() =>
        useRecordCounts({ api, sheet: large, canRecord: true, onSaved }),
      );
      for (const line of large.lines) {
        act(() => result.current.setQuantity(line.countLineId, '9'));
      }
      return { record, onSaved, result, save: () => act(() => result.current.save()) };
    }

    const savedGroup = {
      commandId: '00000000-0000-7000-8000-00000000c0de',
      stockCountId: large.stockCountId,
      lineCount: 1,
      version: 3,
    };

    it('#1077 TC4 a group that was already saved counts as saved and the next one goes out in the same press', async () => {
      const { record, onSaved, result, save } = typeEveryLine();
      record.mockRejectedValueOnce(alreadySaved).mockResolvedValueOnce(savedGroup);

      await save();

      expect(record).toHaveBeenCalledTimes(2);
      expect(onSaved).toHaveBeenCalledOnce();
      expect(result.current.failure).toBeNull();
    });

    it('#1077 TC4 a save whose last group was already saved is saved', async () => {
      const { record, onSaved, result, save } = typeEveryLine();
      record.mockResolvedValueOnce(savedGroup).mockRejectedValueOnce(alreadySaved);

      await save();

      expect(onSaved).toHaveBeenCalledOnce();
      expect(result.current.failure).toBeNull();
    });

    it('#1077 TC4 a refusal after a group that was already saved is shown, and nothing counts as saved', async () => {
      const { record, onSaved, result, save } = typeEveryLine();
      record
        .mockRejectedValueOnce(alreadySaved)
        .mockRejectedValueOnce(
          new InventoryCommandFailure({ code: 'WRITE-001', message: 'Server words.' }),
        );

      await save();

      expect(onSaved).not.toHaveBeenCalled();
      expect(result.current.failure).toBe('Server words.');
    });
  });

  it('CNT-T10 finish reuses the command id when the first attempt fails', async () => {
    const api = new MemoryStockCountApi();
    const finish = vi.spyOn(api, 'finish');
    finish.mockRejectedValueOnce(new Error('offline'));
    if (counting === undefined) {
      throw new Error('The sample has no counting sheet.');
    }
    const savedSheet = {
      ...counting,
      lines: counting.lines.map((line) =>
        line.counted === null ? { ...line, counted: { value: '10', unit: 'PCE' as const } } : line,
      ),
    };
    const { result, unmount } = renderHook(() =>
      useRecordCounts({ api, sheet: savedSheet, canRecord: true, onSaved: vi.fn() }),
    );
    await act(async () => {
      await result.current.finish();
    });
    finish.mockImplementation((command) =>
      Promise.resolve({
        commandId: command.commandId,
        stockCountId: command.stockCountId,
        state: 'review',
        version: 2,
      }),
    );
    await act(async () => {
      await result.current.finish();
    });
    expect(finish.mock.calls[0]?.[0].commandId).toBe(finish.mock.calls[1]?.[0].commandId);
    unmount();
  });

  it('CNT-T10 keeps the count table page after save reloads the sheet', async () => {
    const api = new MemoryStockCountApi();
    const large = sheetWithLines(250);
    vi.spyOn(api, 'sheet').mockImplementation(() => Promise.resolve(large));
    renderCount(api);
    await userEvent.click(await screen.findByRole('button', { name: 'Next page' }));
    const item = large.lines[100]?.item.code ?? '';
    const row = await lineRow(item);
    await userEvent.clear(within(row).getByRole('textbox'));
    await userEvent.type(within(row).getByRole('textbox'), '1');
    await userEvent.click(saveButton());
    await screen.findByRole('button', { name: /Finish counting/ });
    expect(await lineRow(item)).toBeInTheDocument();
    expect(screen.queryByText('Item 1')).toBeNull();
  });

  it('CNT-T10 TC1 shows the base unit beside counted inputs on a blind count', async () => {
    renderCount(new MemoryStockCountApi());
    const row = await lineRow('item_a');
    expect(within(row).getByText('PCE')).toBeInTheDocument();
  });

  it('CNT-T10 saves a counted quantity with surrounding spaces as the trimmed decimal', async () => {
    const api = new MemoryStockCountApi();
    const record = vi.spyOn(api, 'record');
    renderCount(api);
    const itemA = await lineRow('item_a');
    await userEvent.clear(within(itemA).getByRole('textbox'));
    await userEvent.type(within(itemA).getByRole('textbox'), ' 9 ');
    expect(saveButton()).not.toBeDisabled();
    await userEvent.click(saveButton());
    await waitFor(() => {
      expect(record).toHaveBeenCalled();
    });
    const saved = record.mock.calls[0]?.[0].lines.find((line) => line.counted.value === '9');
    expect(saved).toBeDefined();
  });

  it('CNT-T10 names each counted input by line number when item, place, variant and state match', async () => {
    const api = new MemoryStockCountApi();
    if (counting === undefined) {
      throw new Error('The sample has no counting sheet.');
    }
    const template = counting.lines[0];
    if (template === undefined) {
      throw new Error('The sample has no counting line to copy.');
    }
    const twinLines: StockCountSheet['lines'] = [
      {
        ...template,
        countLineId: stockCountSampleId('line', 901),
        lineNo: 1,
        statusReason: 'reason_a',
      },
      {
        ...template,
        countLineId: stockCountSampleId('line', 902),
        lineNo: 2,
        statusReason: 'reason_b',
      },
    ];
    vi.spyOn(api, 'sheet').mockResolvedValue({ ...counting, lines: twinLines, lineCount: 2 });
    renderCount(api);
    const table = await countTable();
    const labels = within(table)
      .getAllByRole('textbox')
      .map((input) => input.getAttribute('aria-label'));
    expect(new Set(labels).size).toBe(2);
    expect(labels).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/line 1\b/i),
        expect.stringMatching(/line 2\b/i),
      ]),
    );
  });

  it('CNT-T11 TC1 shows exact variance decimals and a one-line summary', async () => {
    if (review === undefined) {
      throw new Error('The sample has no review count.');
    }
    const api = new MemoryStockCountApi();
    const place = { id: stockCountSampleId('place', 1), code: 'STO-A1' };
    const item = { id: stockCountSampleId('item', 1), code: 'item_a', name: 'Item A' };
    const line = (
      counted: string,
      variance: string,
      lineNo: number,
    ): StockCountReview['lines'][number] => ({
      countLineId: stockCountSampleId('line', lineNo),
      lineNo,
      place,
      item,
      variant: null,
      status: 'available',
      statusReason: null,
      baseUnit: 'PCE',
      expected: { value: '10', unit: 'PCE' },
      counted: { value: counted, unit: 'PCE' },
      variance: { value: variance, unit: 'PCE' },
      reserved: { value: '0', unit: 'PCE' },
      countedBy: null,
      countedAt: null,
    });
    vi.spyOn(api, 'review').mockResolvedValue({
      ...review,
      varianceLineCount: 1,
      lines: [line('6', '-4', 1), line('10', '0', 2)],
    });
    renderCount(api, { stockCountId: reviewId, canReview: true });
    expect(await screen.findByText('1 line with a variance')).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Variance review' });
    expect(table.textContent).toContain('−4 PCE');
    expect(table.textContent).toContain('0 PCE');
  });

  it('CNT-T11 TC2 marks release held stock on the review table', async () => {
    if (review === undefined) {
      throw new Error('The sample has no review count.');
    }
    const api = new MemoryStockCountApi();
    const shortageLine: StockCountReview['lines'][number] = {
      countLineId: stockCountSampleId('line', 1),
      lineNo: 1,
      place: { id: stockCountSampleId('place', 1), code: 'STO-A1' },
      item: { id: stockCountSampleId('item', 1), code: 'item_a', name: 'Item A' },
      variant: null,
      status: 'available',
      statusReason: null,
      baseUnit: 'PCE',
      expected: { value: '10', unit: 'PCE' },
      counted: { value: '5', unit: 'PCE' },
      variance: { value: '-5', unit: 'PCE' },
      reserved: { value: '7', unit: 'PCE' },
      countedBy: null,
      countedAt: null,
    };
    vi.spyOn(api, 'review').mockResolvedValue({
      ...review,
      varianceLineCount: 1,
      lines: [shortageLine],
    });
    renderCount(api, { stockCountId: reviewId, canReview: true });
    expect(await screen.findByText('Release held stock first')).toBeInTheDocument();
  });

  it('CNT-T11 TC3 does not load the approve review when view-only on a posted count', async () => {
    const api = new MemoryStockCountApi();
    const reviewRead = vi.spyOn(api, 'review');
    renderCount(api, { stockCountId: postedId, canReview: false });
    expect(await screen.findByText('Posted')).toBeInTheDocument();
    expect(reviewRead).not.toHaveBeenCalled();
  });

  it('CNT-T11 TC3 posts with the shown version then shows posted adjustments', async () => {
    if (review === undefined) {
      throw new Error('The sample has no review count.');
    }
    const api = new MemoryStockCountApi();
    const post = vi.spyOn(api, 'post');
    renderCount(api, { stockCountId: reviewId, canReview: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Post count' }));
    await waitFor(() => {
      expect(post).toHaveBeenCalledTimes(1);
    });
    expect(post.mock.calls[0]?.[0].expectedVersion).toBe(review.version);
    const posted = await post.mock.results[0]?.value;
    const movementIds = posted?.movementIds ?? [];
    expect(movementIds.length).toBeGreaterThan(0);
    expect(await screen.findByText('Posted')).toBeInTheDocument();
    for (const movementId of movementIds) {
      expect(await screen.findByText(movementId)).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: movementId })).toBeNull();
    }
  });

  it('CNT-T11 TC3 renders posted adjustment movement ids as links when movementHref is given', async () => {
    if (review === undefined) {
      throw new Error('The sample has no review count.');
    }
    const api = new MemoryStockCountApi();
    const post = vi.spyOn(api, 'post');
    renderCount(api, {
      stockCountId: reviewId,
      canReview: true,
      movementHref: (movementId) => `/inventory/stock?movementId=${movementId}`,
    });
    await userEvent.click(await screen.findByRole('button', { name: 'Post count' }));
    await waitFor(() => {
      expect(post).toHaveBeenCalledTimes(1);
    });
    const posted = await post.mock.results[0]?.value;
    const movementIds = posted?.movementIds ?? [];
    expect(movementIds.length).toBeGreaterThan(0);
    for (const movementId of movementIds) {
      const link = await screen.findByRole('link', { name: movementId });
      expect(link.getAttribute('href')).toContain(movementId);
    }
  });

  it('CNT-T11 TC3 posts with no adjustment links when every line matched', async () => {
    if (review === undefined) {
      throw new Error('The sample has no review count.');
    }
    const matchedLines = review.lines.map((line) => ({
      ...line,
      counted: line.expected,
      variance: { value: '0', unit: line.baseUnit },
    }));
    const matched = {
      ...review,
      lines: matchedLines,
      varianceLineCount: 0,
    };
    const api = new MemoryStockCountApi({ ...stockCountSample, counts: [matched] });
    const post = vi.spyOn(api, 'post');
    renderCount(api, { stockCountId: matched.stockCountId, canReview: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Post count' }));
    await waitFor(() => {
      expect(post).toHaveBeenCalledTimes(1);
    });
    const posted = await post.mock.results[0]?.value;
    expect(posted?.movementIds ?? []).toHaveLength(0);
    expect(await screen.findByText('Posted')).toBeInTheDocument();
    expect(
      await screen.findByText('Every line matched; no adjustments were posted.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Adjustments')).toBeNull();
  });

  it('CNT-T11 TC4 sends the cancel reason and hides cancel without permission', async () => {
    const api = new MemoryStockCountApi();
    const cancel = vi.spyOn(api, 'cancel');
    renderCount(api, { stockCountId: reviewId, canReview: true, canCancel: true });
    await userEvent.click(await screen.findByRole('button', { name: 'Cancel count' }));
    const dialog = await screen.findByRole('dialog');
    await userEvent.click(within(dialog).getByRole('combobox'));
    await userEvent.click(await screen.findByText('Wrong places or items'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel count' }));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(cancel.mock.calls[0]?.[0].reasonCode).toBe(stockCountCancelReasons[2]);
    cleanup();
    renderCount(new MemoryStockCountApi(), {
      stockCountId: reviewId,
      canReview: true,
      canCancel: false,
    });
    await screen.findByRole('table', { name: 'Variance review' });
    expect(screen.queryByRole('button', { name: 'Cancel count' })).toBeNull();
  });

  it('CNT-T11 TC5 summarises 1,200 variances in three adjustments and pages at 100 lines', async () => {
    if (review === undefined) {
      throw new Error('The sample has no review count.');
    }
    const api = new MemoryStockCountApi();
    const template = review.lines[0];
    if (template === undefined) {
      throw new Error('The sample has no review line to copy.');
    }
    const lines = Array.from({ length: 1200 }, (_, index) => ({
      ...template,
      countLineId: stockCountSampleId('line', index + 1),
      lineNo: index + 1,
      item: { ...template.item, code: `item_${index + 1}` },
      variance: { value: '-1', unit: 'PCE' },
    }));
    vi.spyOn(api, 'review').mockResolvedValue({
      ...review,
      lineCount: 1200,
      varianceLineCount: 1200,
      lines,
    });
    renderCount(api, { stockCountId: reviewId, canReview: true });
    expect(
      await screen.findByText('1,200 lines with a variance, posted as 3 adjustments'),
    ).toBeInTheDocument();
    const table = await screen.findByRole('table', { name: 'Variance review' });
    const bodyRows = within(table).getAllByRole('row').slice(1);
    expect(bodyRows.length).toBeLessThanOrEqual(countReviewPageSize);
    expect(bodyRows.length).toBe(countReviewPageSize);
  });

  it('CNT-T10 TC3 shows the scope-changed refusal in plain words on finish', async () => {
    const api = new MemoryStockCountApi();
    vi.spyOn(api, 'finish').mockRejectedValue(
      new InventoryCommandFailure({
        code: 'count_scope_changed',
        message:
          'Stock appeared on the counted places after the count opened. Cancel it and open a new count.',
        field: 'stockCountId',
      }),
    );
    renderCount(api);
    const itemA = await lineRow('item_a');
    await userEvent.type(within(itemA).getByRole('textbox'), '10');
    await userEvent.click(saveButton());
    await userEvent.click(await screen.findByRole('button', { name: 'Finish counting' }));
    expect(
      await screen.findByText(
        'Stock appeared on the counted places after the count opened. Cancel it and open a new count.',
      ),
    ).toBeInTheDocument();
  });
});
