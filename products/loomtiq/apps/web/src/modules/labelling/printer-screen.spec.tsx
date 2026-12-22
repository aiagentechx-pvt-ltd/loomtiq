import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { PrinterScreen } from '@loomtiq/labelling/ui';
import { makeApi, printerGrants, printers, renderInKit } from './labelling-fixtures';

describe('PRT-11 printer screen', () => {
  it('PRT-11 TC1 shows each printer with its name, address, size, dpi and state', async () => {
    renderInKit(<PrinterScreen api={makeApi()} grants={printerGrants} />);
    const goodsIn = (await screen.findByText('Goods-in 1')).closest('tr');
    expect(goodsIn).not.toBeNull();
    const row = within(goodsIn as HTMLElement);
    expect(row.getByText('192.168.1.20')).toBeTruthy();
    expect(row.getByText('100 x 150 mm')).toBeTruthy();
    expect(row.getByText('203 dpi')).toBeTruthy();
    expect(row.getByText('On')).toBeTruthy();
    const dispatch = within(screen.getByText('Dispatch desk').closest('tr') as HTMLElement);
    expect(dispatch.getByText('Switched off')).toBeTruthy();
  });

  it('PRT-11 TC1 shows the error state when the read fails, and reads again on Try again', async () => {
    const listPrinters = vi
      .fn()
      .mockRejectedValueOnce(new Error('down'))
      .mockResolvedValueOnce(printers);
    renderInKit(<PrinterScreen api={makeApi({ listPrinters })} grants={printerGrants} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Goods-in 1')).toBeTruthy();
    expect(listPrinters).toHaveBeenCalledTimes(2);
  });

  it('PRT-11 TC1 narrows the list by the search text', async () => {
    renderInKit(<PrinterScreen api={makeApi()} grants={printerGrants} />);
    await screen.findByText('Goods-in 1');
    fireEvent.change(screen.getByRole('textbox', { name: 'Search printers' }), {
      target: { value: 'dispatch' },
    });
    await waitFor(() => {
      expect(screen.queryByText('Goods-in 1')).toBeNull();
    });
    expect(screen.getByText('Dispatch desk')).toBeTruthy();
  });

  it('PRT-11 TC4 labels every control of the add form and sends one command id for a retry', async () => {
    const savePrinter = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, failure: { code: 'WRITE-001', message: 'Not valid.' } })
      .mockResolvedValueOnce({ ok: true, result: printers[0] });
    renderInKit(<PrinterScreen api={makeApi({ savePrinter })} grants={printerGrants} />);
    await screen.findByText('Goods-in 1');
    fireEvent.click(screen.getByRole('button', { name: 'Add a printer' }));
    const drawer = await screen.findByRole('dialog');
    for (const label of ['Name', 'Address', 'Label width (mm)', 'Label height (mm)']) {
      expect(
        within(drawer).getByLabelText(new RegExp(label.replace(/[()]/g, '\\$&'))),
      ).toBeTruthy();
    }
    expect(within(drawer).getByRole('combobox', { name: /Resolution/ })).toBeTruthy();
    expect(within(drawer).getByRole('switch', { name: /On/ })).toBeTruthy();
    fireEvent.change(within(drawer).getByLabelText(/^Name/), { target: { value: 'Pack bench' } });
    fireEvent.change(within(drawer).getByLabelText(/^Address/), {
      target: { value: '192.168.1.30' },
    });
    fireEvent.change(within(drawer).getByLabelText(/Label width/), { target: { value: '100' } });
    fireEvent.change(within(drawer).getByLabelText(/Label height/), { target: { value: '60' } });
    fireEvent.click(within(drawer).getByRole('button', { name: /Create$/ }));
    expect(await within(drawer).findByText('Not valid.')).toBeTruthy();
    fireEvent.click(await within(drawer).findByRole('button', { name: /Create$/ }));
    await waitFor(() => {
      expect(savePrinter).toHaveBeenCalledTimes(2);
    });
    expect(savePrinter.mock.calls[1]?.[0].commandId).toBe(savePrinter.mock.calls[0]?.[0].commandId);
    expect(savePrinter.mock.calls[0]?.[0]).toMatchObject({
      printerId: null,
      expectedVersion: null,
      name: 'Pack bench',
      host: '192.168.1.30',
      dpi: 203,
      labelWidthMm: 100,
      labelHeightMm: 60,
      active: true,
    });
  });
});
