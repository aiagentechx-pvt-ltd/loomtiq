import { useEffect, useId, useRef } from 'react'
import { SchemaButton } from './antd-button.js'
import { bulkEnterConfirms, focusBulkCancel } from './confirm-guard.js'
import { cx } from './cx.js'
import { HostText } from './host-text.js'

export function BulkConfirmDialog({
  title,
  detail,
  confirmLabel,
  tone,
  onConfirm,
  onCancel,
}: {
  title: string
  detail: string
  confirmLabel: string
  tone: 'danger' | 'neutral' | 'accent'
  onConfirm: () => void
  onCancel: () => void
}) {
  const titleId = useId()
  const bodyId = useId()
  const cancelRef = useRef<HTMLButtonElement>(null)
  const confirmRef = useRef<HTMLButtonElement>(null)
  const openedAt = useRef(0)
  if (openedAt.current === 0) openedAt.current = Date.now()
  const returnTo = useRef<HTMLElement | null>(null)
  if (returnTo.current === null && typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
    returnTo.current = document.activeElement
  }

  useEffect(() => {
    focusBulkCancel(cancelRef.current)
    return () => {
      returnTo.current?.focus()
    }
  }, [])

  return (
    <div className="lmtq-grid-dialog-layer">
      <div
        className="lmtq-grid-dialog"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={bodyId}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onCancel()
            return
          }
          if (event.key === 'Tab') {
            const nodes = [cancelRef.current, confirmRef.current].filter((node): node is HTMLButtonElement => node !== null)
            if (nodes.length === 0) return
            const first = nodes[0]
            const last = nodes[nodes.length - 1]
            if (!first || !last) return
            if (event.shiftKey && document.activeElement === first) {
              event.preventDefault()
              last.focus()
            } else if (!event.shiftKey && document.activeElement === last) {
              event.preventDefault()
              first.focus()
            }
            return
          }
          if (event.key !== 'Enter') return
          event.preventDefault()
          event.stopPropagation()
          if (event.target === cancelRef.current) {
            onCancel()
            return
          }
          const elapsedMs = Date.now() - openedAt.current
          const targetIsConfirm = event.target === confirmRef.current
          if (bulkEnterConfirms({ key: 'Enter', elapsedMs, targetIsConfirm })) onConfirm()
        }}
      >
        <h2 id={titleId} className="lmtq-grid-dialog-title">
          <HostText value={title} />
        </h2>
        <p id={bodyId}>
          <HostText value={detail} />
        </p>
        <div className="lmtq-grid-dialog-actions">
          <SchemaButton ref={cancelRef} type="button" className="lmtq-grid-button" onClick={onCancel}>
            Cancel
          </SchemaButton>
          <SchemaButton
            ref={confirmRef}
            type="button"
            tone={tone}
            className={cx('lmtq-grid-button', `lmtq-grid-button-${tone}`)}
            onClick={onConfirm}
          >
            <HostText value={confirmLabel} />
          </SchemaButton>
        </div>
      </div>
    </div>
  )
}

export function HelpDialog({ onClose }: { onClose: () => void }) {
  const titleId = useId()
  const closeRef = useRef<HTMLButtonElement>(null)
  const returnTo = useRef<HTMLElement | null>(null)
  if (returnTo.current === null && typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
    returnTo.current = document.activeElement
  }
  useEffect(() => {
    closeRef.current?.focus()
    return () => {
      returnTo.current?.focus()
    }
  }, [])
  return (
    <div className="lmtq-grid-dialog-layer">
      <div
        className="lmtq-grid-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={(event) => {
          if (event.key === 'Escape') {
            event.preventDefault()
            event.stopPropagation()
            onClose()
          }
        }}
      >
        <h2 id={titleId} className="lmtq-grid-dialog-title">
          Keyboard
        </h2>
        <ul className="lmtq-grid-help-list">
          <li>Arrows, j, and k move between rows</li>
          <li>Right expands the active row when it has a detail and is collapsed. Left collapses it when it is expanded. Otherwise Left and Right move between columns</li>
          <li>a focuses the active row's actions</li>
          <li>Home and End move to the first and last row</li>
          <li>Enter opens the row</li>
          <li>Space selects the row</li>
          <li>/ focuses search</li>
          <li>? opens this help</li>
          <li>Esc closes this dialog, or clears search and selection</li>
          <li>In server mode the row count is the number the host sends</li>
          <li>A saved view restores sort, filters, and columns</li>
        </ul>
        <div className="lmtq-grid-dialog-actions">
          <SchemaButton ref={closeRef} type="button" className="lmtq-grid-button" onClick={onClose}>
            Close
          </SchemaButton>
        </div>
      </div>
    </div>
  )
}
