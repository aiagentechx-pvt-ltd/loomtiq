import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { labellingErrors } from '@loomtiq/contracts';
import { PrintLabelDialog, type LabelSubjectsToPrint } from '@loomtiq/labelling/ui';
import { makeApi, renderInKit, SUBJECT_ID } from './labelling-fixtures';

const labels: LabelSubjectsToPrint = {
  kind: 'pallet',
  subjects: [{ kind: 'handling_unit', id: SUBJECT_ID }],
};
const reasons = [
  { code: 'damaged', label: 'Label damaged' },
  { code: 'lost', label: 'Label lost' },
];

async function chooseReason(dialog: HTMLElement, label: string) {
  fireEvent.mouseDown(within(dialog).getByRole('combobox', { name: /Reason for the reprint/ }));
  fireEvent.click(await screen.findByTitle(label));
}

describe('PRT-11 print label dialog', () => {
  it('PRT-11 TC2 needs a reason for a subject printed before, and keeps Reprint off until it is set', async () => {
    const api = makeApi();
    renderInKit(
      <PrintLabelDialog
        api={api}
        labels={labels}
        printedBefore
        reasons={reasons}
        onClose={vi.fn()}
      />,
    );
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('combobox', { name: /Reason for the reprint/ });
    const reprint = within(dialog).getByRole('button', { name: /Reprint$/ });
    expect((reprint as HTMLButtonElement).disabled).toBe(true);
    await chooseReason(dialog, 'Label lost');
    await waitFor(() => {
      expect((reprint as HTMLButtonElement).disabled).toBe(false);
    });
    fireEvent.click(reprint);
    await waitFor(() => {
      expect(api.reprint).toHaveBeenCalledTimes(1);
    });
    expect(api.reprint).toHaveBeenCalledWith(
      expect.objectContaining({ reasonCode: 'lost', copies: 1, kind: 'pallet' }),
    );
    expect(api.print).not.toHaveBeenCalled();
  });

  it('PRT-11 TC2 asks for no reason on a first print', async () => {
    const api = makeApi();
    const onPrinted = vi.fn();
    renderInKit(
      <PrintLabelDialog api={api} labels={labels} onClose={vi.fn()} onPrinted={onPrinted} />,
    );
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('combobox', { name: /Printer/ });
    expect(within(dialog).queryByRole('combobox', { name: /Reason/ })).toBeNull();
    expect(within(dialog).getByText('Goods-in 1')).toBeTruthy();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Print' }));
    await waitFor(() => {
      expect(onPrinted).toHaveBeenCalledTimes(1);
    });
    expect(api.print).toHaveBeenCalledWith(expect.objectContaining({ copies: 1 }));
  });

  it('PRT-11 TC3 says the printer did not answer and keeps the printer, copies and reason', async () => {
    const reprint = vi.fn().mockResolvedValue({
      ok: false,
      failure: labellingErrors.printerUnreachable,
    });
    renderInKit(
      <PrintLabelDialog
        api={makeApi({ reprint })}
        labels={labels}
        printedBefore
        reasons={reasons}
        onClose={vi.fn()}
      />,
    );
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('combobox', { name: /Reason for the reprint/ });
    await chooseReason(dialog, 'Label damaged');
    fireEvent.change(within(dialog).getByRole('spinbutton', { name: /Copies/ }), {
      target: { value: '3' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: /Reprint$/ }));
    expect(await within(dialog).findByText(/The printer did not answer/)).toBeTruthy();
    expect(within(dialog).getByText('Goods-in 1')).toBeTruthy();
    expect(within(dialog).getByText('Label damaged')).toBeTruthy();
    expect(
      (within(dialog).getByRole('spinbutton', { name: /Copies/ }) as HTMLInputElement).value,
    ).toBe('3');
    await waitFor(() => {
      expect(
        (within(dialog).getByRole('button', { name: /Reprint$/ }) as HTMLButtonElement).disabled,
      ).toBe(false);
    });
  });

  it('PRT-11 TC4 names every control and leaves each one reachable by keyboard', async () => {
    renderInKit(
      <PrintLabelDialog
        api={makeApi()}
        labels={labels}
        printedBefore
        reasons={reasons}
        onClose={vi.fn()}
      />,
    );
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('combobox', { name: /Reason for the reprint/ });
    const controls = within(dialog).getAllByRole('combobox');
    controls.push(
      within(dialog).getByRole('spinbutton'),
      within(dialog).getByRole('button', { name: 'Cancel' }),
      within(dialog).getByRole('button', { name: /Reprint$/ }),
    );
    expect(controls.length).toBeGreaterThanOrEqual(5);
    for (const control of controls) {
      expect(control.getAttribute('tabindex')).not.toBe('-1');
    }
    expect(within(dialog).getByRole('combobox', { name: /Printer/ })).toBeTruthy();
    expect(within(dialog).getByRole('spinbutton', { name: /Copies/ })).toBeTruthy();
  });
});
