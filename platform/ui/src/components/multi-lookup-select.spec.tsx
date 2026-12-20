import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { MultiLookupSelect } from './multi-lookup-select';

afterEach(cleanup);

const options = [
  { value: 'alpha', label: 'Branch Alpha' },
  { value: 'beta', label: 'Branch Beta' },
  { value: 'gamma', label: 'Gamma Works' },
];

function Harness({
  initial = [],
  onChange,
  error,
  hint,
}: {
  initial?: string[];
  onChange?: (values: string[]) => void;
  error?: string;
  hint?: string;
}) {
  const [values, setValues] = useState(initial);
  return (
    <UiKitProvider>
      <MultiLookupSelect
        labelKey="list.search"
        name="branchIds"
        values={values}
        options={options}
        placeholder="Add a branch"
        hint={hint}
        error={error}
        onChange={(next) => {
          setValues(next);
          onChange?.(next);
        }}
      />
    </UiKitProvider>
  );
}

function pick(label: string) {
  const combobox = screen.getByRole('combobox', { name: 'Search' });
  fireEvent.mouseDown(combobox);
  const item = screen
    .getAllByText(label)
    .find((node) => node.closest('.ant-select-item-option') !== null);
  fireEvent.click(item as HTMLElement);
}

function chipNames() {
  return screen.getAllByRole('button').map((button) => button.getAttribute('aria-label'));
}

describe('#818 MultiLookupSelect', () => {
  it('#818 TC1 picking A then B reports both in order and shows two chips', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    pick('Branch Alpha');
    pick('Branch Beta');
    expect(onChange).toHaveBeenLastCalledWith(['alpha', 'beta']);
    expect(chipNames()).toEqual(['Remove Branch Alpha', 'Remove Branch Beta']);
  });

  it('#818 TC2 the named remove button drops that chip only', () => {
    const onChange = vi.fn();
    render(<Harness initial={['alpha', 'beta']} onChange={onChange} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Branch Alpha' }));
    expect(onChange).toHaveBeenLastCalledWith(['beta']);
    expect(chipNames()).toEqual(['Remove Branch Beta']);
  });

  it('#818 TC2 Enter on a chip button is not swallowed and activating it removes that chip', () => {
    const onChange = vi.fn();
    render(<Harness initial={['alpha', 'beta']} onChange={onChange} />);
    const remove = screen.getByRole('button', { name: 'Remove Branch Alpha' });
    expect(fireEvent.keyDown(remove, { key: 'Enter' })).toBe(true);
    fireEvent.click(remove);
    expect(onChange).toHaveBeenLastCalledWith(['beta']);
  });

  it('#818 TC2 Backspace on a focused chip removes that chip, not the last, and focus returns to the input', () => {
    const onChange = vi.fn();
    render(<Harness initial={['alpha', 'beta']} onChange={onChange} />);
    const remove = screen.getByRole('button', { name: 'Remove Branch Alpha' });
    remove.focus();
    fireEvent.keyDown(remove, { key: 'Backspace' });
    expect(onChange).toHaveBeenLastCalledWith(['beta']);
    expect(screen.getByRole('combobox', { name: 'Search' })).toHaveFocus();
  });

  it('#818 TC3 an error marks the field invalid and sits in the same field', () => {
    const { container } = render(<Harness error="Choose at least one branch" />);
    const combobox = screen.getByRole('combobox', { name: 'Search' });
    expect(combobox).toHaveAttribute('aria-invalid', 'true');
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Choose at least one branch');
    expect(container.querySelector('.lq-field')).toContainElement(alert);
    expect(combobox.getAttribute('aria-describedby')).toContain(alert.id);
  });

  it('#818 TC4 the hint is the description of the field', () => {
    render(<Harness hint="Choose at least one" />);
    const combobox = screen.getByRole('combobox', { name: 'Search' });
    const hint = screen.getByText('Choose at least one');
    expect(combobox.getAttribute('aria-describedby')).toContain(hint.id);
  });

  it('#818 TC5 typing narrows the list, Enter adds, Backspace removes the last chip, no axe violations', async () => {
    const onChange = vi.fn();
    const { container } = render(<Harness initial={['alpha']} onChange={onChange} />);
    const combobox = screen.getByRole('combobox', { name: 'Search' });
    fireEvent.mouseDown(combobox);
    fireEvent.change(combobox, { target: { value: 'gam' } });
    expect(screen.queryByText('Branch Beta')).toBeNull();
    expect(screen.getAllByText('Gamma Works').length).toBeGreaterThan(0);
    fireEvent.keyDown(combobox, { key: 'Enter', keyCode: 13, which: 13 });
    expect(onChange).toHaveBeenLastCalledWith(['alpha', 'gamma']);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });

  it('#818 TC5 Backspace in the empty search removes the last chip', () => {
    const onChange = vi.fn();
    render(<Harness initial={['alpha', 'beta']} onChange={onChange} />);
    const combobox = screen.getByRole('combobox', { name: 'Search' });
    fireEvent.keyDown(combobox, { key: 'Backspace', keyCode: 8, which: 8 });
    expect(onChange).toHaveBeenLastCalledWith(['alpha']);
  });

  it('#818 TC2 disabled chips cannot be removed and a loading field says so', () => {
    render(
      <UiKitProvider>
        <MultiLookupSelect
          labelKey="list.search"
          name="branchIds"
          values={['alpha']}
          options={options}
          disabled
          loading
          onChange={vi.fn()}
        />
      </UiKitProvider>,
    );
    expect(screen.getByRole('button', { name: 'Remove Branch Alpha' })).toBeDisabled();
    expect(screen.getByText('Loading options')).toBeInTheDocument();
  });
});
