import { Button, InputNumber, Space } from 'antd';
import type { ComponentProps } from 'react';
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

/** The value one step up or down, kept inside the range; an empty field starts from the lowest. */
function stepped(value: number | null | undefined, step: number, range: Range) {
  const next = (value ?? range.min ?? 0) + step;
  return Math.min(range.max ?? next, Math.max(range.min ?? next, next));
}

interface Range {
  min?: number;
  max?: number;
}

/**
 * A number with − and + buttons either side, as the Security design draws it. The buttons are
 * left out of the tab order: the input steps with ArrowUp and ArrowDown, as a spinbutton does.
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
  const atMin = filled && min !== undefined && value <= min;
  const atMax = filled && max !== undefined && value >= max;
  return (
    <div className="lq-number-stepper">
      <Space.Compact>
        <Button
          className="lq-number-step"
          tabIndex={-1}
          aria-label={t('form.number.decrease', { field: label })}
          disabled={locked || atMin}
          onClick={() => onChange?.(stepped(value, -step, { min, max }))}
        >
          −
        </Button>
        <InputNumber
          {...input}
          value={value}
          min={min}
          max={max}
          step={step}
          controls={false}
          className="lq-number-stepper-input"
          classNames={{ input: 'lq-number-stepper-text' }}
          aria-valuetext={filled && unit ? `${value} ${unit}` : undefined}
          onChange={(next) => onChange?.(typeof next === 'number' ? next : null)}
        />
        <Button
          className="lq-number-step"
          tabIndex={-1}
          aria-label={t('form.number.increase', { field: label })}
          disabled={locked || atMax}
          onClick={() => onChange?.(stepped(value, step, { min, max }))}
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
