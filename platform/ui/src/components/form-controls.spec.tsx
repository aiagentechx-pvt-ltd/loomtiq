import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { StatusChip } from './controls';
import { FormDialog } from './dialogs';
import { DateField, LookupSelect, PlainDateField, TextField, formatPlainDate } from './fields';
import { UiKitProvider } from '../provider/ui-provider';

afterEach(cleanup);

function renderIn(node: ReactNode) {
  return render(<UiKitProvider timeZone="Asia/Kolkata">{node}</UiKitProvider>);
}

describe('StatusChip', () => {
  it('shows the status as a word', () => {
    renderIn(<StatusChip tone="success">Active</StatusChip>);
    expect(screen.getByText('Active')).toBeInTheDocument();
  });
});

describe('PlainDateField', () => {
  it('formats a plain date through the shared formatter without a zone shift', () => {
    expect(formatPlainDate('2026-11-15')).toBe('15 Nov 2026');
    expect(formatPlainDate('2026-01-01')).toBe('1 Jan 2026');
    expect(formatPlainDate('not a date')).toBe('not a date');
  });

  it('shows the label, the date and an error', () => {
    renderIn(
      <PlainDateField
        labelKey="form.field.effectiveFrom"
        name="effectiveOn"
        value="2026-11-15"
        required
        error="Enter a date."
      />,
    );
    expect(screen.getByLabelText(/Effective from/)).toHaveValue('15 Nov 2026');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a date.');
  });

  it.each(['5 Dec 2026', '2026-12-05'])('takes a typed date, %s', (typed) => {
    const onChange = vi.fn();
    renderIn(<PlainDateField labelKey="form.field.effectiveFrom" name="on" onChange={onChange} />);
    const input = screen.getByLabelText(/Effective from/);
    expect(input).not.toHaveAttribute('readonly');
    fireEvent.mouseDown(input);
    fireEvent.change(input, { target: { value: typed } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('2026-12-05');
  });
});

describe('DateField', () => {
  it('takes a typed date as the branch calendar date', () => {
    const onChange = vi.fn();
    renderIn(<DateField labelKey="form.field.effectiveFrom" name="from" onChange={onChange} />);
    const input = screen.getByLabelText(/Effective from/);
    expect(input).not.toHaveAttribute('readonly');
    fireEvent.mouseDown(input);
    fireEvent.change(input, { target: { value: '5 Dec 2026' } });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
    expect(onChange).toHaveBeenLastCalledWith('2026-12-04T18:30:00.000Z');
  });
});

describe('FormDialog', () => {
  it('confirms and cancels, and holds the confirm back when told to', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    const { rerender } = renderIn(
      <FormDialog
        open
        title="Make inactive"
        confirmLabel="Make inactive"
        onConfirm={onConfirm}
        onCancel={onCancel}
      >
        <p>Reason goes here</p>
      </FormDialog>,
    );
    expect(screen.getByText('Reason goes here')).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Make inactive' }).at(-1) as HTMLElement);
    expect(onConfirm).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledOnce();
    rerender(
      <UiKitProvider timeZone="Asia/Kolkata">
        <FormDialog
          open
          title="Make inactive"
          confirmLabel="Make inactive"
          confirmDisabled
          onConfirm={onConfirm}
          onCancel={onCancel}
        >
          <p>Reason goes here</p>
        </FormDialog>
      </UiKitProvider>,
    );
    expect(screen.getAllByRole('button', { name: 'Make inactive' }).at(-1)).toBeDisabled();
  });
});

describe('fields that find or narrow are filled', () => {
  it('draws a filter text field and select filled, and a form field outlined', () => {
    const { container } = renderIn(
      <>
        <TextField labelKey="list.search" name="search" filter />
        <TextField labelKey="list.search" name="name" />
        <LookupSelect labelKey="list.search" name="status" options={[]} filter />
      </>,
    );
    const [search, name] = container.querySelectorAll('input[name="search"], input[name="name"]');
    expect(search).toHaveClass('ant-input-filled');
    expect(name).toHaveClass('ant-input-outlined');
    expect(container.querySelector('.ant-select')).toHaveClass('ant-select-filled');
  });
});
