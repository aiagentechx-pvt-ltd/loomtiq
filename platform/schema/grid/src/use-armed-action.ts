import { useEffect, useId, useRef, useState, type KeyboardEvent, type MouseEvent, type RefObject } from 'react'
import { CONFIRM_ARM_MS } from './confirm-guard.js'

export interface UseArmedActionOptions {
  timeoutMs?: number
  onConfirm: () => void
  hint?: string
}

export interface UseArmedActionResult {
  armed: boolean
  arm: () => void
  disarm: () => void
  hint: string | null
  buttonRef: RefObject<HTMLButtonElement | null>
  buttonProps: {
    ref: RefObject<HTMLButtonElement | null>
    onClick: (event: MouseEvent<HTMLButtonElement>) => void
    onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void
    onBlur: () => void
    'aria-describedby'?: string
  }
  hintProps: {
    id: string
    role: 'status'
    'aria-live': 'polite'
  }
}

/**
 * S-3. The first key or click arms the action and moves focus to the
 * button. Enter or a second click confirms. Blur or the timeout clears the hint.
 * The grid does not call this; hosts do, for a single-item decision.
 */
export function useArmedAction(options: UseArmedActionOptions): UseArmedActionResult {
  const timeoutMs = options.timeoutMs ?? 5000
  const [armedAt, setArmedAt] = useState<number | null>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const hintId = useId()
  const armed = armedAt !== null
  const onConfirm = options.onConfirm

  useEffect(() => {
    if (armedAt === null) return
    const timer = window.setTimeout(() => setArmedAt(null), timeoutMs)
    return () => window.clearTimeout(timer)
  }, [armedAt, timeoutMs])

  useEffect(() => {
    if (armedAt === null) return
    buttonRef.current?.focus()
  }, [armedAt])

  function arm() {
    setArmedAt(Date.now())
  }

  function confirm() {
    onConfirm()
    setArmedAt(null)
  }

  function commit() {
    if (armedAt === null) {
      arm()
      return
    }
    if (Date.now() - armedAt < CONFIRM_ARM_MS) return
    confirm()
  }

  function onClick(event: MouseEvent<HTMLButtonElement>) {
    event.preventDefault()
    commit()
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    if (event.repeat) return
    commit()
  }

  function onBlur() {
    disarmOnBlur(() => setArmedAt(null))
  }

  return {
    armed,
    arm,
    disarm: () => setArmedAt(null),
    hint: armed ? (options.hint ?? 'Press Enter to confirm') : null,
    buttonRef,
    buttonProps: {
      ref: buttonRef,
      onClick,
      onKeyDown,
      onBlur,
      ...(armed ? { 'aria-describedby': hintId } : {}),
    },
    hintProps: {
      id: hintId,
      role: 'status',
      'aria-live': 'polite',
    },
  }
}

export function disarmOnBlur(disarm: () => void): void {
  disarm()
}
