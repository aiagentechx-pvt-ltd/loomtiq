import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Resizer } from './resizer';

afterEach(() => {
  cleanup();
});

function renderResizer(props: { value?: number; edge: 'start' | 'end' }) {
  const onChange = vi.fn();
  const onInput = vi.fn();
  const onAbort = vi.fn();
  render(
    <Resizer
      value={props.value ?? 232}
      min={184}
      max={400}
      edge={props.edge}
      label="Resize screen list"
      onChange={onChange}
      onInput={onInput}
      onAbort={onAbort}
    />,
  );
  return {
    onChange,
    onInput,
    onAbort,
    handle: screen.getByRole('separator', { name: 'Resize screen list' }),
  };
}

describe('Resizer', () => {
  it('is a focusable vertical separator that reports its value and range', () => {
    const { handle } = renderResizer({ edge: 'end' });
    expect(handle).toHaveAttribute('tabindex', '0');
    expect(handle).toHaveAttribute('aria-orientation', 'vertical');
    expect(handle).toHaveAttribute('aria-valuenow', '232');
    expect(handle).toHaveAttribute('aria-valuemin', '184');
    expect(handle).toHaveAttribute('aria-valuemax', '400');
  });

  it('grows with ArrowRight on an end edge and shrinks with ArrowLeft', () => {
    const { handle, onChange } = renderResizer({ edge: 'end' });
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith(240);
    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith(224);
  });

  it('flips the arrows on a start edge', () => {
    const { handle, onChange } = renderResizer({ edge: 'start' });
    fireEvent.keyDown(handle, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenLastCalledWith(224);
    fireEvent.keyDown(handle, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenLastCalledWith(240);
  });

  it('clamps steps to the minimum and maximum', () => {
    const atMax = renderResizer({ edge: 'end', value: 396 });
    fireEvent.keyDown(atMax.handle, { key: 'ArrowRight' });
    expect(atMax.onChange).toHaveBeenLastCalledWith(400);
    cleanup();
    const atMin = renderResizer({ edge: 'end', value: 188 });
    fireEvent.keyDown(atMin.handle, { key: 'ArrowLeft' });
    expect(atMin.onChange).toHaveBeenLastCalledWith(184);
  });

  it('jumps to the minimum on Home and the maximum on End, on either edge', () => {
    for (const edge of ['start', 'end'] as const) {
      const { handle, onChange } = renderResizer({ edge });
      fireEvent.keyDown(handle, { key: 'Home' });
      expect(onChange).toHaveBeenLastCalledWith(184);
      fireEvent.keyDown(handle, { key: 'End' });
      expect(onChange).toHaveBeenLastCalledWith(400);
      cleanup();
    }
  });

  it('ignores other keys', () => {
    const { handle, onChange } = renderResizer({ edge: 'end' });
    fireEvent.keyDown(handle, { key: 'a' });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('follows a pointer drag live, flipped on a start edge and clamped', () => {
    const end = renderResizer({ edge: 'end' });
    fireEvent.pointerDown(end.handle, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(end.handle, { clientX: 130, pointerId: 1 });
    expect(end.handle).toHaveAttribute('aria-valuenow', '262');
    expect(end.onInput).toHaveBeenLastCalledWith(262);
    fireEvent.pointerMove(end.handle, { clientX: 1000, pointerId: 1 });
    expect(end.handle).toHaveAttribute('aria-valuenow', '400');
    expect(end.onInput).toHaveBeenLastCalledWith(400);
    cleanup();

    const start = renderResizer({ edge: 'start' });
    fireEvent.pointerDown(start.handle, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(start.handle, { clientX: 130, pointerId: 1 });
    expect(start.handle).toHaveAttribute('aria-valuenow', '202');
    expect(start.onInput).toHaveBeenLastCalledWith(202);
  });

  it('commits a drag once, on pointer-up, and not on every move', () => {
    const { handle, onChange } = renderResizer({ edge: 'end' });
    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 110, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 130, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.pointerUp(handle, { clientX: 130, pointerId: 1 });
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenCalledWith(262);
    fireEvent.pointerMove(handle, { clientX: 50, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientX: 50, pointerId: 1 });
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  it('aborts the drag, committing nothing, when the pointer is cancelled', () => {
    const { handle, onChange, onAbort } = renderResizer({ edge: 'end' });
    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 1 });
    fireEvent.pointerMove(handle, { clientX: 120, pointerId: 1 });
    expect(handle).toHaveAttribute('aria-valuenow', '252');
    fireEvent.pointerCancel(handle, { pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
    expect(onAbort).toHaveBeenCalledTimes(1);
    expect(handle).toHaveAttribute('aria-valuenow', '232');
    fireEvent.pointerUp(handle, { clientX: 120, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
  });

  it('does not abort on a cancel outside a drag', () => {
    const { handle, onAbort } = renderResizer({ edge: 'end' });
    fireEvent.pointerCancel(handle, { pointerId: 1 });
    expect(onAbort).not.toHaveBeenCalled();
  });

  it('writes nothing for a click without movement', () => {
    const { handle, onChange } = renderResizer({ edge: 'end' });
    fireEvent.pointerDown(handle, { clientX: 100, pointerId: 1 });
    fireEvent.pointerUp(handle, { clientX: 100, pointerId: 1 });
    expect(onChange).not.toHaveBeenCalled();
  });
});
