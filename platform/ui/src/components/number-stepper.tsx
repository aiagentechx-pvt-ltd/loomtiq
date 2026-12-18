import { Button, InputNumber, Space } from 'antd';
import type { ComponentProps, KeyboardEvent } from 'react';
import { useMessages } from '../provider/use-ui';

export interface NumberControlProps {
  /** Draws − and + buttons either side of the value, in place of the small arrows. */
  stepper?: boolean;
  /** The input's own props, shared with the plain number field. */
  input: ComponentProps<typeof InputNumber>;
  /** The field's label, for the names of the two buttons. */
  label: string;
  value?: number | null;
  onChange?: (value: number | null) => void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
}

function decimalPlaces(number: number) {
  return String(number).split('.')[1]?.length ?? 0;
}

/**
 * The value `step` up or down, kept inside the range; an empty field starts from the lowest. The
 * sum is rounded to the finest decimals of the value and the step, so 0.1 + 0.2 reads 0.3.
 */
function stepped(value: number | null | undefined, step: number, range: Range) {
  const from = value ?? range.min ?? 0;
  const next = Number((from + step).toFixed(Math.max(decimalPlaces(from), decimalPlaces(step))));
  return Math.min(range.max ?? next, Math.max(range.min ?? next, next));
}

/** Whether the value sits at or beyond the lowest or the highest the range allows. */
function reachedLimits(value: number | null | undefined, range: Range) {
  const filled = typeof value === 'number';
  return {
    atMin: filled && range.min !== undefined && value <= range.min,
    atMax: filled && range.max !== undefined && value >= range.max,
  };
}

interface Range {
  min?: number;
  max?: number;
}

/** Shift with an arrow key steps ten times as far, as the plain number input does. */
const SHIFT_STEPS = 10;

/**
 * ArrowUp and ArrowDown step by hand, because the input has no `min` or `max` to stop them. A key
 * pressed while an input method is composing text belongs to that method.
 */
function stepOnArrow(
  event: KeyboardEvent<HTMLInputElement>,
  stepBy: (direction: 1 | -1, times: number) => void,
) {
  if (event.nativeEvent.isComposing) {
    return;
  }
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') {
    return;
  }
  event.preventDefault();
  stepBy(event.key === 'ArrowUp' ? 1 : -1, event.shiftKey ? SHIFT_STEPS : 1);
}

/**
 * A number with − and + buttons either side, as the Security design draws it. The buttons are
 * left out of the tab order: the input steps with ArrowUp and ArrowDown, as a spinbutton does.
 * The input is given no `min` or `max`, which would pull a typed 481 back to 480: a typed value
 * reaches `onChange` as typed, so the screen's own range message shows. The buttons and the arrow
 * keys stop at the limits, and the input states them with `aria-valuemin` and `aria-valuemax`.
 */
function NumberStepper({
  input,
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  unit,
}: Omit<NumberControlProps, 'stepper'>) {
  const t = useMessages();
  const locked = Boolean(input.readOnly) || Boolean(input.disabled);
  const filled = typeof value === 'number';
  const { atMin, atMax } = reachedLimits(value, { min, max });
  const blocked = (direction: 1 | -1) => locked || (direction === 1 ? atMax : atMin);
  const stepBy = (direction: 1 | -1, times = 1) => {
    if (!blocked(direction)) {
      onChange?.(stepped(value, direction * step * times, { min, max }));
    }
  };
  return (
    <div className="lq-number-stepper">
      <Space.Compact>
        <Button
          className="lq-number-step"
          tabIndex={-1}
          aria-label={t('form.number.decrease', { field: label })}
          disabled={blocked(-1)}
          onClick={() => stepBy(-1)}
        >
          −
        </Button>
        <InputNumber
          {...input}
          value={value}
          step={step}
          controls={false}
          keyboard={false}
          aria-valuemin={min}
          aria-valuemax={max}
          className="lq-number-stepper-input"
          classNames={{ input: 'lq-number-stepper-text' }}
          aria-valuetext={filled && unit ? `${value} ${unit}` : undefined}
          onKeyDown={(event) => stepOnArrow(event, stepBy)}
          onChange={(next) => onChange?.(typeof next === 'number' ? next : null)}
        />
        <Button
          className="lq-number-step"
          tabIndex={-1}
          aria-label={t('form.number.increase', { field: label })}
          disabled={blocked(1)}
          onClick={() => stepBy(1)}
        >
          +
        </Button>
      </Space.Compact>
      {unit ? <span className="lq-number-unit">{unit}</span> : null}
    </div>
  );
}

/** A number input: the plain one that fills its row, or the stepper. */
export function NumberControl({ stepper, ...props }: NumberControlProps) {
  if (stepper) {
    return <NumberStepper {...props} />;
  }
  const { input, value, onChange, min, max, step } = props;
  return (
    <InputNumber
      {...input}
      value={value}
      min={min}
      max={max}
      step={step}
      style={{ width: '100%' }}
      onChange={(next) => onChange?.(typeof next === 'number' ? next : null)}
    />
  );
}
