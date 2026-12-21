import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { ReviewDialog } from './dialogs';
import { Button, Checkbox, Code, Input, Select, Tabs } from './controls';

afterEach(cleanup);

function renderInKit(node: ReactNode) {
  return render(<UiKitProvider timeZone="Asia/Kolkata">{node}</UiKitProvider>);
}

describe('controls', () => {
  it('draws a code as plain text with the kit code class', () => {
    render(<Code>HO-CBE</Code>);
    const code = screen.getByText('HO-CBE');
    expect(code.tagName).toBe('SPAN');
    expect(code.className).toBe('lq-code');
    expect(code.getAttribute('style')).toBeNull();
  });

  it('clicks a button', () => {
    const onClick = vi.fn();
    render(
      <Button primary onClick={onClick}>
        Add
      </Button>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('#560 TC2 keeps the primary fill when kind is tonal', () => {
    renderInKit(
      <Button primary kind="tonal">
        Confirm GRN
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Confirm GRN' });
    expect(button.className).toContain('ant-btn-primary');
    expect(button.className).not.toContain('ant-btn-variant-filled');
  });

  it('passes the checked state, not the event', () => {
    const onChange = vi.fn();
    render(
      <Checkbox checked={false} onChange={onChange}>
        Manage
      </Checkbox>,
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Manage' }));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('passes the input text, not the event', () => {
    const onChange = vi.fn();
    render(<Input aria-label="Branch 1" value="" onChange={onChange} />);
    fireEvent.change(screen.getByRole('textbox', { name: 'Branch 1' }), {
      target: { value: 'B01' },
    });
    expect(onChange).toHaveBeenCalledWith('B01');
  });

  it('labels a select and disables it', () => {
    render(
      <Select
        aria-label="Level 1"
        value="corporate"
        disabled
        options={[{ value: 'corporate', label: 'Corporate' }]}
      />,
    );
    expect(screen.getByRole('combobox', { name: 'Level 1' })).toBeDisabled();
    expect(screen.getByText('Corporate')).toBeInTheDocument();
  });

  it('shows the placeholder while no value is chosen', () => {
    render(
      <Select
        aria-label="Level 1"
        placeholder="Choose a level"
        options={[{ value: 'corporate', label: 'Corporate' }]}
      />,
    );
    expect(screen.getByText('Choose a level')).toBeInTheDocument();
  });

  it('KIT-14 TC2 fills its container by default', () => {
    const { container } = renderInKit(
      <Select aria-label="Dock" options={[{ value: 'a', label: 'Dock A' }]} />,
    );
    expect(container.querySelector<HTMLElement>('.ant-select')?.style.width).toBe('100%');
  });

  it('KIT-14 TC2 stays near 200px and still shrinks on a narrow width when compact', () => {
    const { container } = renderInKit(
      <Select aria-label="Dock" options={[{ value: 'a', label: 'Dock A' }]} width="compact" />,
    );
    const select = container.querySelector<HTMLElement>('.ant-select');
    expect(select?.style.width).toBe('200px');
    expect(select?.style.maxWidth).toBe('100%');
  });

  it('names a box with no text beside it', () => {
    const onChange = vi.fn();
    render(<Checkbox aria-label="Order, Approve" checked onChange={onChange} />);
    const box = screen.getByRole('checkbox', { name: 'Order, Approve' });
    expect(box).toBeChecked();
    fireEvent.click(box);
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('switches tabs by key', () => {
    const onChange = vi.fn();
    render(
      <Tabs
        aria-label="Modules"
        active="a"
        items={[
          { key: 'a', label: 'Alpha' },
          { key: 'b', label: 'Beta' },
        ]}
        onChange={onChange}
      />,
    );
    expect(screen.getByRole('tab', { name: 'Alpha' })).toHaveAttribute('aria-selected', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Beta' }));
    expect(onChange).toHaveBeenCalledWith('b');
  });

  it('shows a review dialog with its own content and buttons', () => {
    const onConfirm = vi.fn();
    const onCancel = vi.fn();
    render(
      <ReviewDialog
        open
        title="Save 2 changes?"
        cancelLabel="Keep editing"
        confirmLabel="Save for 6 people"
        onConfirm={onConfirm}
        onCancel={onCancel}
      >
        <p>Adds export</p>
      </ReviewDialog>,
    );
    expect(screen.getByRole('dialog', { name: 'Save 2 changes?' })).toBeInTheDocument();
    expect(screen.getByText('Adds export')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save for 6 people' }));
    expect(onConfirm).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  describe('review dialog outside close', () => {
    function renderReview(keepOpenOnOutside: boolean) {
      const onCancel = vi.fn();
      render(
        <ReviewDialog
          open
          title="Code issued"
          cancelLabel="Done"
          confirmLabel="Copy code"
          keepOpenOnOutside={keepOpenOnOutside}
          onConfirm={vi.fn()}
          onCancel={onCancel}
        >
          <p>K7QM</p>
        </ReviewDialog>,
      );
      return onCancel;
    }

    function clickMask() {
      const mask = screen.getByRole('dialog').parentElement;
      if (!mask) {
        throw new Error('the dialog has no wrap');
      }
      fireEvent.mouseDown(mask);
      fireEvent.mouseUp(mask);
      fireEvent.click(mask);
    }

    it('closes on a mask click and on Esc by default', () => {
      const onCancel = renderReview(false);
      clickMask();
      expect(onCancel).toHaveBeenCalledOnce();
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape', keyCode: 27 });
      expect(onCancel).toHaveBeenCalledTimes(2);
    });

    it('stays open on a mask click and on Esc when keepOpenOnOutside is set, and still closes on Done', () => {
      const onCancel = renderReview(true);
      clickMask();
      fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape', keyCode: 27 });
      expect(onCancel).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Done' }));
      expect(onCancel).toHaveBeenCalledOnce();
    });
  });
});
