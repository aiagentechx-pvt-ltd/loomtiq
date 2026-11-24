export type GridCommand =
  | { type: 'move'; delta: number }
  | { type: 'move-col'; delta: number }
  | { type: 'home' }
  | { type: 'end' }
  | { type: 'open' }
  | { type: 'toggle' }
  | { type: 'search' }
  | { type: 'help' }
  | { type: 'clear' }
  /** `a` moves focus to the active row's actions. Documented in the keyboard help. */
  | { type: 'actions' }
  | { type: 'ignore' }

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

export function commandFor(
  key: string,
  modifiers?: { altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean },
): GridCommand {
  if (modifiers?.altKey || modifiers?.ctrlKey || modifiers?.metaKey) return { type: 'ignore' }
  if (key === 'ArrowDown' || key === 'j') return { type: 'move', delta: 1 }
  if (key === 'ArrowUp' || key === 'k') return { type: 'move', delta: -1 }
  if (key === 'ArrowRight') return { type: 'move-col', delta: 1 }
  if (key === 'ArrowLeft') return { type: 'move-col', delta: -1 }
  if (key === 'Home') return { type: 'home' }
  if (key === 'End') return { type: 'end' }
  if (key === 'Enter') return { type: 'open' }
  if (key === ' ') return { type: 'toggle' }
  if (key === '/') return { type: 'search' }
  if (key === '?') return { type: 'help' }
  if (key === 'Escape') return { type: 'clear' }
  if (key === 'a' || key === 'A') return { type: 'actions' }
  return { type: 'ignore' }
}
