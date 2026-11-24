import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

export interface ResizerProps {
  value: number;
  min: number;
  max: number;
  /** The edge of the panel the handle sits on. On the start edge, moving right shrinks the panel. */
  edge: 'start' | 'end';
  label: string;
  /** Commits a width: each keyboard step, and once at the end of a drag. */
  onChange(next: number): void;
  /** The live width during a drag, for showing it without committing it; `onChange` ends it. */
  onInput?(next: number): void;
  /** The drag ended with no commit: the handle went away, or the browser cancelled the pointer. */
  onAbort?(): void;
}

const step = 8;

/** A keyboard and pointer resize handle on the edge of a panel. */
export function Resizer({
  value,
  min,
  max,
  edge,
  label,
  onChange,
  onInput,
  onAbort,
}: ResizerProps) {
  const drag = useRef<{ x: number; value: number; live?: number } | null>(null);
  const abort = useRef(onAbort);
  const [live, setLive] = useState<number | null>(null);
  const clamp = (next: number) => Math.min(max, Math.max(min, next));
  const sign = edge === 'end' ? 1 : -1;
  const shown = live ?? value;

  useEffect(() => {
    abort.current = onAbort;
  }, [onAbort]);
  // An unmount mid-drag never sees pointer-up, so the parent's live width would stay.
  useEffect(
    () => () => {
      if (drag.current) {
        drag.current = null;
        abort.current?.();
      }
    },
    [],
  );

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next: Record<string, number> = {
      ArrowRight: value + sign * step,
      ArrowLeft: value - sign * step,
      Home: min,
      End: max,
    };
    const target = next[event.key];
    if (target === undefined) {
      return;
    }
    event.preventDefault();
    onChange(clamp(target));
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    drag.current = { x: event.clientX, value };
    event.currentTarget.setPointerCapture?.(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) {
      return;
    }
    const next = clamp(drag.current.value + sign * (event.clientX - drag.current.x));
    drag.current.live = next;
    setLive(next);
    onInput?.(next);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const ended = drag.current;
    if (!ended) {
      return;
    }
    drag.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    setLive(null);
    // The ref, not the state, so a move not yet rendered is still committed. Any drag commits,
    // even back to the start width, so a parent showing `onInput` widths can drop them.
    if (ended.live !== undefined) {
      onChange(ended.live);
    }
  };

  // The browser took the pointer (a scroll, a system gesture), so the drag ends with no commit.
  const onPointerCancel = (event: PointerEvent<HTMLDivElement>) => {
    if (!drag.current) {
      return;
    }
    drag.current = null;
    event.currentTarget.releasePointerCapture?.(event.pointerId);
    setLive(null);
    onAbort?.();
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation="vertical"
      aria-valuenow={shown}
      aria-valuemin={min}
      aria-valuemax={max}
      className="lq-frame-resizer"
      data-edge={edge}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
    />
  );
}
