import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Select, StatusChip } from './controls';
import { ConfirmDialog, FormDialog, WhereUsedDialog } from './dialogs';
import { DateField, LookupSelect, PlainDateField, TextField, formatPlainDate } from './fields';
import { UiKitProvider } from '../provider/ui-provider';

const focusCss = readFileSync(join(__dirname, '../theme/focus.css'), 'utf8');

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

describe('a label that arrives as data', () => {
  it('#1134 TC1 names a text field, also when it is required and wrong', () => {
    renderIn(
      <TextField label="Actual length (m)" name="length" required error="Enter a number." />,
    );

    expect(screen.getByRole('textbox', { name: /^Actual length \(m\)/ })).toBeRequired();
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription('Enter a number.');
  });

  it('#1134 TC2 names a date field, also when it is required and wrong', () => {
    renderIn(
      <PlainDateField label="Best before" name="bestBefore" required error="Enter a date." />,
    );

    expect(screen.getByRole('textbox', { name: /^Best before/ })).toBeRequired();
    expect(screen.getByRole('textbox')).toHaveAccessibleDescription('Enter a date.');
  });
});

describe('LookupSelect', () => {
  it('#1134 TC4 reads out its error, then its hint', () => {
    renderIn(
      <LookupSelect
        label="Grade"
        name="grade"
        options={[]}
        hint="From the mill."
        error="Choose one."
      />,
    );

    expect(screen.getByRole('combobox', { name: 'Grade' })).toHaveAccessibleDescription(
      'Choose one. From the mill.',
    );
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
  it('#706 TC1 gives the dialog body the kit variables and no canvas background of its own', () => {
    renderIn(
      <FormDialog
        open
        title="Make inactive"
        confirmLabel="Save"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      >
        <p>Reason goes here</p>
      </FormDialog>,
    );
    const variableHost = screen.getByText('Reason goes here').closest('.lq-root');
    expect(variableHost?.getAttribute('style')).toMatch(/--lq-text:\s*\S+/);
    expect(variableHost?.parentElement).toHaveClass('lq-dialog-body');
    expect(focusCss).toMatch(/\.lq-dialog-body \.lq-root\b[^{]*\{[^}]*background:\s*transparent/);
  });

  it('#706 TC2 gives the confirm and where-used dialog bodies the kit variables too', () => {
    renderIn(
      <>
        <ConfirmDialog
          open
          titleKey="form.confirm.moveTitle"
          body="Confirm body"
          confirmKey="form.confirm.move"
          onConfirm={vi.fn()}
          onCancel={vi.fn()}
        />
        <WhereUsedDialog open rows={[{ key: 'a', label: 'Used by STO-A1' }]} onClose={vi.fn()} />
      </>,
    );
    for (const text of ['Confirm body', 'Used by STO-A1']) {
      const variableHost = screen.getByText(text).closest('.lq-root');
      expect(variableHost?.getAttribute('style')).toMatch(/--lq-text:\s*\S+/);
      expect(variableHost?.closest('.lq-dialog-body')).not.toBeNull();
    }
  });

  it('#706 TC3 keeps the page colour scheme inside a dialog body', () => {
    render(
      <UiKitProvider timeZone="Asia/Kolkata" colorScheme="dark">
        <FormDialog open title="Dark" confirmLabel="Save" onConfirm={vi.fn()} onCancel={vi.fn()}>
          <p>Dark body</p>
        </FormDialog>
      </UiKitProvider>,
    );
    expect(screen.getByText('Dark body').closest('.lq-root')).toHaveAttribute(
      'data-color-scheme',
      'dark',
    );
  });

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

describe('FormDialog footer', () => {
  it('#820 TC1 offers Cancel and the named action when it has a confirm label', () => {
    renderIn(
      <FormDialog
        open
        title="Invite"
        confirmLabel="Send invite"
        onConfirm={vi.fn()}
        onCancel={vi.fn()}
      >
        <p>Fields</p>
      </FormDialog>,
    );
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Send invite' })).toHaveClass('ant-btn-primary');
    const primaryButtons = document.querySelectorAll('.ant-modal-footer .ant-btn-primary');
    expect(primaryButtons).toHaveLength(1);
  });

  it('#820 TC2 offers one primary Close that calls onCancel when it has no confirm label', () => {
    const onCancel = vi.fn();
    renderIn(
      <FormDialog open title="Invite sent" onCancel={onCancel}>
        <p>Link</p>
      </FormDialog>,
    );
    expect(screen.queryByRole('button', { name: 'Cancel' })).not.toBeInTheDocument();
    const footerClose = document.querySelector('.ant-modal-footer .ant-btn-primary');
    if (footerClose === null) throw new Error('The FormDialog footer has no primary button.');
    expect(footerClose).toHaveTextContent('Close');
    expect(document.querySelectorAll('.ant-modal-footer button')).toHaveLength(1);
    fireEvent.click(footerClose);
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it.each([
    ['with a confirm label', true],
    ['without one', false],
  ])('#820 TC3 calls onCancel on Escape and on the close icon %s', (_name, withConfirm) => {
    const onCancel = vi.fn();
    renderIn(
      withConfirm ? (
        <FormDialog open title="Invite" confirmLabel="Send" onConfirm={vi.fn()} onCancel={onCancel}>
          <p>Fields</p>
        </FormDialog>
      ) : (
        <FormDialog open title="Invite" onCancel={onCancel}>
          <p>Fields</p>
        </FormDialog>
      ),
    );
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape', code: 'Escape' });
    expect(onCancel).toHaveBeenCalledTimes(1);
    const closeIcon = document.querySelector('.ant-modal-close');
    if (closeIcon === null) throw new Error('The FormDialog has no close icon.');
    fireEvent.click(closeIcon);
    expect(onCancel).toHaveBeenCalledTimes(2);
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

describe('PICK-02 server search', () => {
  const options = [
    { value: 'a1', label: 'STO-A1' },
    { value: 'b1', label: 'QUA-B1' },
  ];

  function typeIn(input: HTMLElement, text: string) {
    fireEvent.mouseDown(input);
    fireEvent.change(input, { target: { value: text } });
  }

  function optionLabels() {
    return screen.getAllByRole('option', { hidden: true }).map((o) => o.getAttribute('aria-label'));
  }

  it('PICK-02 TC1 the search is sent once after the pause', () => {
    vi.useFakeTimers();
    try {
      const onSearch = vi.fn();
      renderIn(<Select aria-label="Place" options={options} onSearch={onSearch} />);
      const input = screen.getByRole('combobox', { name: 'Place' });
      typeIn(input, 'b');
      vi.advanceTimersByTime(200);
      typeIn(input, 'bin');
      vi.advanceTimersByTime(299);
      expect(onSearch).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(onSearch).toHaveBeenCalledOnce();
      expect(onSearch).toHaveBeenCalledWith('bin');
    } finally {
      vi.useRealTimers();
    }
  });

  it('PICK-02 TC2 the list shows exactly the options passed, not narrowed by the typed text', () => {
    renderIn(<Select aria-label="Place" options={options} onSearch={vi.fn()} />);
    typeIn(screen.getByRole('combobox', { name: 'Place' }), 'zzz');
    expect(optionLabels()).toEqual(['STO-A1', 'QUA-B1']);
  });

  it('PICK-02 TC3 Load more is the last option only while more exist, and loads once per press', async () => {
    const onLoadMore = vi.fn();
    const onChange = vi.fn();
    renderIn(
      <Select
        aria-label="Place"
        options={options}
        value="a1"
        onChange={onChange}
        onSearch={vi.fn()}
        hasMore
        onLoadMore={onLoadMore}
      />,
    );
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Place' }));
    expect(
      Array.from(document.querySelectorAll('.ant-select-item-option-content')).map(
        (row) => row.textContent,
      ),
    ).toEqual(['STO-A1', 'QUA-B1', 'Load more']);
    fireEvent.click(screen.getByText('Load more'));
    expect(onLoadMore).toHaveBeenCalledOnce();
    expect(onChange).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByText('Load more')).toBeInTheDocument();
    cleanup();
    renderIn(
      <Select
        aria-label="Place"
        options={options}
        value="a1"
        onSearch={vi.fn()}
        hasMore={false}
        onLoadMore={onLoadMore}
      />,
    );
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Place' }));
    expect(screen.queryByText('Load more')).not.toBeInTheDocument();
  });

  it('PICK-02 TC3 with nothing chosen, Load more never becomes the picked item and works again', async () => {
    const onLoadMore = vi.fn();
    renderIn(
      <Select
        aria-label="Place"
        options={options}
        onSearch={vi.fn()}
        hasMore
        onLoadMore={onLoadMore}
      />,
    );
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Place' }));
    fireEvent.click(screen.getByText('Load more'));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(document.querySelector('.ant-select-selection-item')).toBeNull();
    expect(screen.getAllByRole('option', { hidden: true }).at(-1)).toHaveAttribute(
      'aria-selected',
      'false',
    );
    fireEvent.click(screen.getByText('Load more'));
    expect(onLoadMore).toHaveBeenCalledTimes(2);
  });

  it('PICK-02 TC4 a loading search shows the busy state and the lookup says so', () => {
    const { container } = renderIn(
      <>
        <Select aria-label="Place" options={[]} onSearch={vi.fn()} loading />
        <LookupSelect labelKey="list.search" name="place" options={[]} onSearch={vi.fn()} loading />
      </>,
    );
    expect(container.querySelector('.ant-select-loading')).not.toBeNull();
    expect(screen.getByText('Loading options')).toBeInTheDocument();
  });

  it('PICK-02 TC5 without onSearch a searchable select still narrows on the label', () => {
    renderIn(<Select aria-label="Place" options={options} searchable />);
    typeIn(screen.getByRole('combobox', { name: 'Place' }), 'QUA');
    expect(optionLabels()).toEqual(['QUA-B1']);
  });

  it('PICK-02 TC5 a lookup select without onSearch narrows on the label, not on the value', () => {
    renderIn(<LookupSelect labelKey="list.search" name="place" options={options} />);
    typeIn(screen.getByRole('combobox', { name: 'Search' }), 'QUA');
    expect(optionLabels()).toEqual(['QUA-B1']);
  });

  it('PICK-02 TC6 the keyboard reaches Load more, which keeps the value, the list and the text', async () => {
    const onLoadMore = vi.fn();
    const onChange = vi.fn();
    renderIn(
      <Select
        aria-label="Place"
        options={options}
        value="a1"
        onChange={onChange}
        onSearch={vi.fn()}
        hasMore
        onLoadMore={onLoadMore}
      />,
    );
    const input = screen.getByRole('combobox', { name: 'Place' });
    typeIn(input, 'bin');
    fireEvent.keyDown(input, { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 });
    fireEvent.keyDown(input, { key: 'ArrowDown', code: 'ArrowDown', keyCode: 40 });
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter', keyCode: 13 });
    expect(onLoadMore).toHaveBeenCalledOnce();
    expect(onChange).not.toHaveBeenCalled();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(input).toHaveValue('bin');
    expect(input).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Load more')).toBeInTheDocument();
  });
});
