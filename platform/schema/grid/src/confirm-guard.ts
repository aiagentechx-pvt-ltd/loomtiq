/** Shared by the bulk dialog and useArmedAction (S-3). */
export const CONFIRM_ARM_MS = 400

/**
 * Enter confirms a bulk action only after the dialog has been open long enough
 * that the key is not the one that opened it, and only when the confirm button
 * is the event target.
 */
export function bulkEnterConfirms(input: { key: string; elapsedMs: number; targetIsConfirm: boolean }): boolean {
  if (input.key !== 'Enter') return false
  if (input.elapsedMs < CONFIRM_ARM_MS) return false
  return input.targetIsConfirm
}

export function focusBulkCancel(button: HTMLButtonElement | null): void {
  button?.focus()
}

/** Danger always confirms. `confirm: false` is the only immediate bulk action. */
export function bulkNeedsConfirm(action: { tone?: string; confirm?: boolean | string }): boolean {
  if (action.tone === 'danger') return true
  if (action.confirm === false) return false
  return true
}
