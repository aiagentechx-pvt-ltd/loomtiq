import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { useState, type ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NumberField, SwitchField, type NumberFieldProps } from './fields';
import { UiKitProvider } from '../provider/ui-provider';

afterEach(cleanup);

const wrap = (node: ReactNode, scheme: 'light' | 'dark' = 'light') =>
  render(<UiKitProvider colorScheme={scheme}>{node}</UiKitProvider>);

function SwitchHarness({
  onChange,
  ...rest
}: {
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  readOnly?: boolean;
}) {
  const [checked, setChecked] = useState(false);
  return (
    <SwitchField
      labelKey="form.field.title"
      checked={checked}
      onChange={(next) => {
        setChecked(next);
        onChange(next);
      }}
      {...rest}
    />
  );
}

function StepperHarness(props: Partial<NumberFieldProps>) {
  const [value, setValue] = useState<number | null>(props.value ?? 10);
  return (
    <NumberField
      labelKey="form.field.quantity"
      name="length"
      stepper
      min={8}
      max={12}
      step={2}
      {...props}
      value={value}
      onChange={(next) => {
        setValue(next);
        props.onChange?.(next);
      }}
    />
  );
}

describe('SwitchField', () => {
  it('KIT-07 TC1 toggles with a click and with Space, and is named by its label', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    wrap(<SwitchHarness onChange={onChange} />);
    const control = screen.getByRole('switch', { name: 'Title' });
    expect(control).toHaveAttribute('aria-checked', 'false');
    await user.click(control);
    expect(onChange).toHaveBeenLastCalledWith(true);
    expect(control).toHaveAttribute('aria-checked', 'true');
    control.focus();
    await user.keyboard(' ');
    expect(onChange).toHaveBeenLastCalledWith(false);
    expect(control).toHaveAttribute('aria-checked', 'false');
  });

  it('KIT-07 TC1 is not operable when disabled', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    wrap(<SwitchHarness onChange={onChange} disabled />);
    const control = screen.getByRole('switch', { name: 'Title' });
    expect(control).toBeDisabled();
    await user.click(control);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('KIT-07 TC1 stays focusable but refuses a change when read-only', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    wrap(<SwitchHarness onChange={onChange} readOnly />);
    const control = screen.getByRole('switch', { name: 'Title' });
    expect(control).toBeEnabled();
    expect(control).toHaveAttribute('aria-readonly', 'true');
    await user.click(control);
    control.focus();
    expect(control).toHaveFocus();
    await user.keyboard(' ');
    expect(onChange).not.toHaveBeenCalled();
    expect(control).toHaveAttribute('aria-checked', 'false');
  });

  it('KIT-07 TC1 ties the error and then the hint to the switch', () => {
    wrap(<SwitchField labelKey="form.field.title" checked hint="A hint." error="An error." />);
    const control = screen.getByRole('switch');
    expect(control).toHaveAccessibleDescription('An error. A hint.');
    expect(screen.getByRole('alert')).toHaveTextContent('An error.');
  });
});

describe('NumberField stepper', () => {
  it('KIT-07 TC2 steps by step and stops at max and min', async () => {
    const user = userEvent.setup();
    wrap(<StepperHarness />);
    const input = screen.getByRole('spinbutton');
    await user.click(screen.getByRole('button', { name: 'Increase Quantity' }));
    expect(input).toHaveValue('12');
    expect(screen.getByRole('button', { name: 'Increase Quantity' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Decrease Quantity' }));
    await user.click(screen.getByRole('button', { name: 'Decrease Quantity' }));
    expect(input).toHaveValue('8');
    expect(screen.getByRole('button', { name: 'Decrease Quantity' })).toBeDisabled();
  });

  it('KIT-07 TC2 keeps the buttons out of the tab order and steps with ArrowUp and ArrowDown', async () => {
    const user = userEvent.setup();
    wrap(<StepperHarness />);
    const input = screen.getByRole('spinbutton');
    expect(screen.getByRole('button', { name: 'Increase Quantity' })).toHaveAttribute(
      'tabindex',
      '-1',
    );
    input.focus();
    await user.keyboard('{ArrowUp}');
    expect(input).toHaveValue('12');
    await user.keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    expect(input).toHaveValue('8');
  });

  it('KIT-07 TC2 still takes a typed value and states its range to screen readers', async () => {
    const user = userEvent.setup();
    wrap(<StepperHarness />);
    const input = screen.getByRole('spinbutton', { name: 'Quantity' });
    expect(input).toHaveAttribute('aria-valuemin', '8');
    expect(input).toHaveAttribute('aria-valuemax', '12');
    expect(input).toHaveAttribute('aria-valuenow', '10');
    await user.clear(input);
    await user.type(input, '9');
    expect(input).toHaveAttribute('aria-valuenow', '9');
  });

  it('KIT-07 TC2 shows the unit after the stepper and reads it with the value', () => {
    wrap(<StepperHarness unitKey="unit.symbol.MTR" />);
    expect(screen.getByText('m')).toBeInTheDocument();
    expect(screen.getByRole('spinbutton')).toHaveAttribute('aria-valuetext', '10 m');
  });

  it('KIT-07 TC2 turns both buttons off when read-only', () => {
    wrap(<StepperHarness readOnly />);
    expect(screen.getByRole('button', { name: 'Increase Quantity' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Decrease Quantity' })).toBeDisabled();
  });
});

/** A screen's way: the range message comes from the value the field reported. */
function ScreenHarness({ onChange }: { onChange: (value: number | null) => void }) {
  const [value, setValue] = useState<number | null>(10);
  const outOfRange = value !== null && (value < 8 || value > 12);
  return (
    <NumberField
      labelKey="form.field.quantity"
      name="length"
      stepper
      min={8}
      max={12}
      value={value}
      error={outOfRange ? 'Enter 8 to 12.' : undefined}
      onChange={(next) => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

describe('KIT-09 NumberField stepper limits', () => {
  it('KIT-09 TC1 reports a typed value outside the range unchanged and shows the screen error', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    wrap(<ScreenHarness onChange={onChange} />);
    const input = screen.getByRole('spinbutton');
    expect(screen.queryByText('Enter 8 to 12.')).not.toBeInTheDocument();
    await user.clear(input);
    await user.type(input, '13');
    await user.tab();
    expect(onChange).toHaveBeenLastCalledWith(13);
    expect(input).toHaveValue('13');
    expect(input).toHaveAttribute('aria-valuenow', '13');
    expect(screen.getByText('Enter 8 to 12.')).toBeInTheDocument();
  });

  it.each([
    ['read-only', { readOnly: true }],
    ['derived', { derived: true }],
  ])('KIT-09 TC2 does not step a %s stepper with the arrow keys', async (_name, props) => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    wrap(<StepperHarness {...props} onChange={onChange} />);
    screen.getByRole('spinbutton').focus();
    await user.keyboard('{ArrowUp}{ArrowDown}');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('KIT-09 TC2 does not step past a limit with the arrow keys, even from outside the range', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    wrap(<StepperHarness value={13} onChange={onChange} />);
    screen.getByRole('spinbutton').focus();
    await user.keyboard('{ArrowUp}');
    expect(onChange).not.toHaveBeenCalled();
    await user.keyboard('{ArrowDown}');
    expect(onChange).toHaveBeenCalledExactlyOnceWith(11);
  });

  it('KIT-09 TC2 steps ten steps with Shift and without float drift', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    wrap(<StepperHarness value={0.1} min={0} max={5} step={0.2} onChange={onChange} />);
    screen.getByRole('spinbutton').focus();
    await user.keyboard('{ArrowUp}');
    expect(onChange).toHaveBeenLastCalledWith(0.3);
    await user.keyboard('{Shift>}{ArrowUp}{/Shift}');
    expect(onChange).toHaveBeenLastCalledWith(2.3);
  });

  it('KIT-09 TC2 turns + off at max and - off at min', () => {
    wrap(<StepperHarness value={12} />);
    expect(screen.getByRole('button', { name: 'Increase Quantity' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Decrease Quantity' })).toBeEnabled();
    cleanup();
    wrap(<StepperHarness value={8} />);
    expect(screen.getByRole('button', { name: 'Decrease Quantity' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Increase Quantity' })).toBeEnabled();
  });

  it('KIT-09 TC3 exposes a spinbutton with min, max and now', () => {
    wrap(<StepperHarness />);
    const input = screen.getByRole('spinbutton');
    expect(input).toHaveAttribute('aria-valuemin', '8');
    expect(input).toHaveAttribute('aria-valuemax', '12');
    expect(input).toHaveAttribute('aria-valuenow', '10');
  });
});

describe('KIT-07 TC4 accessibility', () => {
  const states: Record<string, ReactNode> = {
    'switch on': <SwitchField labelKey="form.field.title" checked hint="A hint." />,
    'switch off': <SwitchField labelKey="form.field.title" checked={false} />,
    'switch disabled': <SwitchField labelKey="form.field.title" checked disabled />,
    'switch read-only': <SwitchField labelKey="form.field.title" checked readOnly />,
    'switch error': <SwitchField labelKey="form.field.title" checked={false} error="Required." />,
    'stepper in the middle': <StepperHarness />,
    'stepper at min': <StepperHarness value={8} />,
    'stepper at max': <StepperHarness value={12} />,
    'stepper with unit': <StepperHarness unitKey="unit.symbol.MTR" />,
    'stepper read-only': <StepperHarness readOnly />,
    'stepper error': <StepperHarness error="Out of range." />,
    'stepper out of range': <StepperHarness value={13} error="Enter 8 to 12." />,
  };

  it.each(Object.keys(states))('has no axe violations for %s', async (name) => {
    const { container } = wrap(states[name]);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
