import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LineItems, type LineItemsColumn } from './line-items';
import { UiKitProvider } from '../provider/ui-provider';

afterEach(cleanup);

type SampleRow = {
  id: string;
  code: string;
  qty: string;
  unit: string;
  active: boolean;
};

const columns: readonly LineItemsColumn[] = [
  { key: 'code', label: 'Code', kind: 'text', width: 120 },
  { key: 'qty', label: 'Quantity', kind: 'quantity', width: 100 },
  {
    key: 'unit',
    label: 'Unit',
    kind: 'select',
    options: [
      { value: 'MTR', label: 'MTR' },
      { value: 'KG', label: 'KG' },
    ],
  },
  { key: 'active', label: 'Active', kind: 'checkbox' },
];

const initialRows: SampleRow[] = [
  { id: 'r1', code: 'FAB-01', qty: '12.5', unit: 'MTR', active: true },
  { id: 'r2', code: '', qty: '', unit: 'KG', active: false },
];

function wrap(
  rows: SampleRow[],
  onChange: (next: SampleRow[]) => void,
  errors?: Record<string, string>,
) {
  return render(
    <UiKitProvider>
      <LineItems
        columns={columns}
        rows={rows}
        onChange={onChange}
        errors={errors}
        addLabelKey="form.lineItems.addRow"
        rowKey={(row) => row.id}
        createRow={() => ({
          id: `r${rows.length + 1}`,
          code: '',
          qty: '',
          unit: 'MTR',
          active: false,
        })}
      />
    </UiKitProvider>,
  );
}

describe('LineItems', () => {
  it('#549 TC1 shows a cell error tied to its control with aria-describedby', () => {
    wrap(initialRows, vi.fn(), { 'r2/code': 'Enter a code.' });

    const codeField = screen.getByRole('textbox', { name: 'Code, row 2' });
    expect(codeField).toHaveAttribute('aria-describedby', expect.stringContaining('-error'));
    expect(codeField).toHaveAttribute('aria-invalid', 'true');
    const describedId = codeField.getAttribute('aria-describedby');
    expect(describedId).toBeTruthy();
    const alert = document.getElementById(describedId ?? '');
    expect(alert).toHaveTextContent('Enter a code.');
    expect(alert).toHaveAttribute('role', 'alert');
  });

  it('#549 TC1 ties a select cell error to its control and draws the error status', () => {
    wrap(initialRows, vi.fn(), { 'r2/unit': 'Choose a unit.' });

    const unitField = screen.getByRole('combobox', { name: 'Unit, row 2' });
    expect(unitField).toHaveAttribute('aria-describedby', expect.stringContaining('-error'));
    expect(unitField).toHaveAttribute('aria-invalid', 'true');
    expect(unitField.closest('.ant-select')).toHaveClass('ant-select-status-error');
  });

  it('#549 TC1 ties a checkbox cell error to its control with aria-describedby', () => {
    wrap(initialRows, vi.fn(), { 'r2/active': 'Confirm active.' });

    const activeField = screen.getByRole('checkbox', { name: 'Active, row 2' });
    expect(activeField).toHaveAttribute('aria-describedby', expect.stringContaining('-error'));
    expect(activeField).toHaveAttribute('aria-invalid', 'true');
    const describedId = activeField.getAttribute('aria-describedby');
    expect(document.getElementById(describedId ?? '')).toHaveTextContent('Confirm active.');
  });

  it('#549 TC1 adds and removes a row through the row actions', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    wrap(initialRows, onChange);

    await user.click(screen.getByRole('button', { name: 'Add row' }));
    expect(onChange).toHaveBeenCalledWith([
      ...initialRows,
      { id: 'r3', code: '', qty: '', unit: 'MTR', active: false },
    ]);

    onChange.mockClear();
    await user.click(screen.getByRole('button', { name: 'Remove row 2' }));
    expect(onChange).toHaveBeenCalledWith([initialRows[0]]);
  });

  it('#549 TC1 moves focus along the row with Tab only', async () => {
    const user = userEvent.setup();
    wrap(initialRows, vi.fn());

    const firstCode = screen.getByRole('textbox', { name: 'Code, row 1' });
    firstCode.focus();
    await user.tab();
    expect(screen.getByRole('textbox', { name: 'Quantity, row 1' })).toHaveFocus();
    await user.tab();
    const unit = screen.getByRole('combobox', { name: 'Unit, row 1' });
    expect(unit).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('checkbox', { name: 'Active, row 1' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Remove row 1' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('textbox', { name: 'Code, row 2' })).toHaveFocus();
  });
});
