import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { UndoToast } from './undo-toast';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function draw(props: Partial<Parameters<typeof UndoToast>[0]> = {}) {
  const onTimeout = vi.fn();
  render(
    <UiKitProvider>
      <UndoToast text="2 widgets added" onTimeout={onTimeout} {...props} />
    </UiKitProvider>,
  );
  return { onTimeout };
}

describe('UndoToast', () => {
  it('announces the text as a status', () => {
    draw();
    expect(screen.getByRole('status').textContent).toContain('2 widgets added');
  });

  it('floats over the page by default, and sits in the flow when inline', () => {
    draw();
    expect(screen.getByRole('status').style.position).toBe('fixed');
    cleanup();
    draw({ inline: true });
    const status = screen.getByRole('status');
    expect(status.style.position).toBe('');
    expect(status.style.transform).toBe('');
  });

  it('calls onAction from the action button', () => {
    const onAction = vi.fn();
    draw({ actionLabel: 'Undo', onAction });
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    expect(onAction).toHaveBeenCalledOnce();
  });

  it('shows no button without onAction', () => {
    draw({ actionLabel: 'Undo' });
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('times out after 10 000 ms and not before', () => {
    vi.useFakeTimers();
    const { onTimeout } = draw();
    act(() => {
      vi.advanceTimersByTime(9_999);
    });
    expect(onTimeout).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onTimeout).toHaveBeenCalledOnce();
  });

  it('draws Undo in the inverse text colour, which the toast sits on in either scheme', () => {
    draw({ actionLabel: 'Undo', onAction: vi.fn() });
    expect(screen.getByRole('button', { name: 'Undo' }).className).toContain('ant-btn-background-ghost');
    const css = [...document.querySelectorAll('style')].map((style) => style.textContent).join('\n');
    expect(css).toContain('-default-ghost-color:var(--lq-color-inverse-text)');
    expect(css).toContain('-default-ghost-border-color:var(--lq-color-inverse-text)');
  });
});
