import { cleanup, fireEvent, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PutAwayQueuePage, PutAwayQueueRow } from '@loomtiq/contracts';
import { MemoryInventoryReadApi } from '@loomtiq/inventory/ui';
import {
  cellTexts,
  findSamplePlaces,
  heldRow,
  inspectionRow,
  looseRow,
  looseRowOf,
  putAwayTable,
  readApiOver,
  renderScreen,
  renderScreenWith,
  rowOf,
  unitRow,
} from './put-away-screen-fixtures';

afterEach(cleanup);

describe('put-away screen', () => {
  it('#717 TC1 opens on Released and counts the pallets of the open tab', async () => {
    renderScreen(new MemoryInventoryReadApi());

    expect(await screen.findByRole('heading', { name: 'Pallets ready (6)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Released' })).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getByRole('tab', { name: 'QC hold' }));

    expect(await screen.findByRole('heading', { name: 'Pallets ready (2)' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'QC hold' })).toHaveAttribute('aria-selected', 'true');
  });

  it('#717 TC2 shows no Pick and no Change on the QC hold tab', async () => {
    renderScreen(readApiOver(() => [unitRow, looseRow, inspectionRow, heldRow]));
    await putAwayTable();

    fireEvent.click(screen.getByRole('tab', { name: 'QC hold' }));

    const table = await putAwayTable();
    expect(await within(table).findByText('QC hold')).toBeInTheDocument();
    expect(within(table).queryByText('Waiting')).toBeNull();
    expect(within(table).queryByRole('columnheader', { name: 'Pick' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Change the place of/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Put away selected/ })).toBeNull();
  });

  it('#717 TC3 a pallet row shows its code and type, contents, no bin yet with Change, why and status', async () => {
    renderScreen(readApiOver(() => [unitRow, looseRow]));
    const table = await putAwayTable();

    const cells = cellTexts(rowOf(table, 'PAL-1'));

    expect(cells).toEqual([
      '',
      'PAL-1pallet',
      '1 unit · Packing film · LOT-1 + 2 more',
      '—',
      'No suggestion rules are set up yet',
      'Waiting',
      'Change',
    ]);
    expect(
      within(rowOf(table, 'PAL-1')).getByRole('checkbox', { name: 'Select PAL-1 RCV-1' }),
    ).toBeInTheDocument();
  });

  it('#717 TC3 the units inside a pallet come from its unit count, and a lone pallet shows none', async () => {
    const lonePallet: PutAwayQueueRow = {
      ...unitRow,
      rowKey: 'handling_unit:u3',
      handlingUnit: {
        id: '0199b2a0-7c31-7abc-8def-770000000095',
        code: 'PAL-3',
        typeKey: 'pallet',
      },
      unitCount: 1,
    };
    renderScreen(readApiOver(() => [{ ...unitRow, unitCount: 4 }, lonePallet]));
    const table = await putAwayTable();

    expect(cellTexts(rowOf(table, 'PAL-1'))[2]).toBe('3 units · Packing film · LOT-1 + 2 more');
    expect(cellTexts(rowOf(table, 'PAL-3'))[2]).toBe('Packing film · LOT-1 + 2 more');
  });

  it('#717 TC4 a loose row shows a dash for the pallet and its own item, lot and quantity', async () => {
    renderScreen(readApiOver(() => [looseRow]));
    const table = await putAwayTable();

    const cells = cellTexts(looseRowOf(table));

    expect(cells).toEqual([
      '',
      '—',
      '7.500000 PCE · Corrugated board',
      '—',
      'No suggestion rules are set up yet',
      'Waiting',
      'Change',
    ]);
  });

  it('#717 TC6 without unit commands a pallet cannot be picked but a loose line can', async () => {
    renderScreenWith({
      api: readApiOver(() => [unitRow, looseRow]),
      putAway: vi.fn(),
      canSave: true,
      findPlaces: findSamplePlaces,
    });
    const table = await putAwayTable();

    expect(within(table).queryByRole('checkbox', { name: 'Select PAL-1 RCV-1' })).toBeNull();
    expect(
      within(table).getByRole('checkbox', { name: 'Select ITEM-200 — RCV-1' }),
    ).toBeInTheDocument();
  });

  it('#717 TC7 shows no Pick, no Change and no footer without the put-away save right', async () => {
    renderScreen(
      readApiOver(() => [unitRow, looseRow]),
      {},
      false,
    );
    const table = await putAwayTable();

    expect(within(table).queryByRole('columnheader', { name: 'Pick' })).toBeNull();
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Change the place of/ })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Put away selected/ })).toBeNull();
  });

  it('#717 TC8 shows loading, empty, failed with Try again, and Load more', async () => {
    const waiting = new MemoryInventoryReadApi();
    vi.spyOn(waiting, 'putAwayQueue').mockReturnValue(new Promise(() => undefined));
    renderScreen(waiting);
    expect(screen.getByText('Loading')).toBeInTheDocument();
    cleanup();

    renderScreen(readApiOver(() => []));
    expect(
      await screen.findByText('No released stock is waiting for put-away.'),
    ).toBeInTheDocument();
    cleanup();

    const failing = new MemoryInventoryReadApi();
    vi.spyOn(failing, 'putAwayQueue')
      .mockRejectedValueOnce(new Error('offline'))
      .mockImplementation(() =>
        new MemoryInventoryReadApi().putAwayQueue({ bucket: 'released', pageSize: 50 }),
      );
    renderScreen(failing);
    expect(await screen.findByText('Stock could not be loaded.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await putAwayTable()).toBeInTheDocument();
    cleanup();

    const counts = { released: 2, to_inspection: 0, qc_hold: 0 };
    const paged = new MemoryInventoryReadApi();
    vi.spyOn(paged, 'putAwayQueue')
      .mockResolvedValueOnce({
        rows: [unitRow],
        nextPageToken: 'next',
        counts,
      } satisfies PutAwayQueuePage)
      .mockResolvedValueOnce({
        rows: [looseRow],
        nextPageToken: null,
        counts: { ...counts, released: 99 },
      });
    renderScreen(paged);
    await putAwayTable();
    fireEvent.click(screen.getByRole('button', { name: 'Load more' }));
    expect(await screen.findByText('Corrugated board', { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Pallets ready (2)' })).toBeInTheDocument();
    expect(paged.putAwayQueue).toHaveBeenLastCalledWith(
      expect.objectContaining({ bucket: 'released', pageToken: 'next' }),
    );
  });

  it('#717 TC9 marks a picked row as selected', async () => {
    renderScreen(readApiOver(() => [unitRow, looseRow]));
    const table = await putAwayTable();
    const row = rowOf(table, 'PAL-1');
    expect(row).toHaveAttribute('aria-selected', 'false');

    fireEvent.click(within(row).getByRole('checkbox', { name: 'Select PAL-1 RCV-1' }));

    expect(row).toHaveAttribute('aria-selected', 'true');
    expect(looseRowOf(table)).toHaveAttribute('aria-selected', 'false');
  });

  it('#717 TC9 has no axe violations with a row picked', async () => {
    const { container } = renderScreen(readApiOver(() => [unitRow, looseRow]));
    await putAwayTable();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Select PAL-1 RCV-1' }));

    const results = await axe.run(container, { resultTypes: ['violations'] });

    expect(results.violations, JSON.stringify(results.violations, null, 2)).toEqual([]);
  });
});
