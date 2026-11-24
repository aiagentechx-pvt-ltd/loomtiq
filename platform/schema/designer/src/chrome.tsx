import { useEffect, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'
import { KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import { sortableKeyboardCoordinates } from '@dnd-kit/sortable'
import { DESIGNER_MESSAGES, type DesignerMessageKey } from './messages.js'
import { SchemaTheme } from './theme.js'

export const DEBOUNCE_MS = 200

type Text = Record<DesignerMessageKey, string>

export function DesignerShell(props: { classPrefix?: string; label: string; theme?: 'light' | 'dark' | 'system'; children: ReactNode }) {
  const [mounted, setMounted] = useState(false)
  useEffect(() => {
    setMounted(true)
  }, [])
  const mode = props.theme === 'dark' ? 'dark' : props.theme === 'light' ? 'light' : undefined
  const body = mounted ? (
    props.children
  ) : (
    <div className={`lmtq-root lmtq-designer lmtq-designer-placeholder${prefixClassOf(props.classPrefix)}`} data-lmtq-ready="false">
      {props.label}
    </div>
  )
  return <SchemaTheme mode={mode}>{body}</SchemaTheme>
}

export function useContainerNarrow(ref: RefObject<HTMLElement | null>): boolean {
  const [narrow, setNarrow] = useState(false)
  useEffect(() => {
    const node = ref.current
    if (!node || typeof ResizeObserver === 'undefined') return undefined
    const observer = new ResizeObserver((entries) => {
      const width = entries[0]?.contentRect.width ?? 0
      setNarrow(width > 0 && width < 1200)
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [ref])
  return narrow
}

export function useDesignerSensors() {
  return useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
}

export function handleUndoKey(event: ReactKeyboardEvent<HTMLElement>, mode: string, undo: () => void, redo: () => void) {
  if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== 'z') return
  event.preventDefault()
  event.stopPropagation()
  if (mode !== 'edit') return
  if (event.shiftKey) redo()
  else undo()
}

export function MenuPortal(props: {
  children: ReactNode
  target: HTMLElement | null
  theme?: 'light' | 'dark' | 'system'
  classPrefix?: string
}) {
  if (!props.target) return null
  const mode = props.theme === 'dark' ? 'dark' : props.theme === 'light' ? 'light' : undefined
  return createPortal(
    <SchemaTheme mode={mode}>
      <div className={`lmtq-root${prefixClassOf(props.classPrefix)}`} data-theme={themeAttr(props.theme)}>
        {props.children}
      </div>
    </SchemaTheme>,
    props.target,
  )
}

export function messagesOf(overrides: Partial<Text> | undefined): Text {
  return { ...DESIGNER_MESSAGES, ...overrides }
}

export function themeAttr(theme: 'light' | 'dark' | 'system' | undefined): 'light' | 'dark' | undefined {
  if (theme === 'light' || theme === 'dark') return theme
  return undefined
}

export function prefixClassOf(prefix: string | undefined): string {
  if (!prefix || prefix === 'lmtq') return ''
  if (!/^[a-z][a-z0-9-]{0,20}$/.test(prefix)) return ''
  return ` ${prefix}-root`
}

export function sortableStyle(transform: { x: number; y: number } | null, transition: string | undefined): CSSProperties | undefined {
  if (!transform) return undefined
  return { transform: `translate3d(${transform.x}px, ${transform.y}px, 0)`, transition }
}
