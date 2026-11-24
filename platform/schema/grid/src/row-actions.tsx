import { useEffect, useId, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import { SchemaButton } from './antd-button.js'
import { cx } from './cx.js'
import { HostText } from './host-text.js'
import type { RowAction } from './types.js'

export function RowActions({
  actions,
  rowId,
  compact,
  opened,
  onOpened,
  onRun,
}: {
  actions: readonly RowAction[]
  rowId: string
  compact: boolean
  opened: boolean
  onOpened: (rowId: string | null) => void
  onRun: (action: RowAction, rowId: string) => void
}) {
  const groupRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!opened) return
    const node = groupRef.current
    if (!node) return
    const item = node.querySelector<HTMLButtonElement>('[role="menuitem"]') ?? node.querySelector('button')
    item?.focus()
  }, [opened, compact, rowId])

  if (actions.length === 0) return null
  const menu = compact && opened
  const buttons = actions.map((action) => (
    <ActionButton key={action.id} action={action} menu={compact} onRun={() => onRun(action, rowId)} />
  ))
  return (
    <div
      ref={groupRef}
      className="lmtq-grid-actions"
      role={compact ? undefined : 'group'}
      aria-label={compact ? undefined : `Actions for row ${rowId}`}
      data-lmtq-row-actions={rowId}
      onKeyDown={(event) => onActionKeys(event, onOpened)}
    >
      {compact ? (
        <SchemaButton
          type="button"
          className="lmtq-grid-button"
          aria-haspopup="menu"
          aria-expanded={opened}
          aria-label={`Actions for row ${rowId}`}
          onClick={(event) => {
            event.stopPropagation()
            onOpened(opened ? null : rowId)
          }}
        >
          Actions
        </SchemaButton>
      ) : null}
      {menu ? (
        <div role="menu" aria-label={`Actions for row ${rowId}`}>
          {buttons}
        </div>
      ) : compact ? null : (
        buttons
      )}
    </div>
  )
}

function ActionButton({ action, menu, onRun }: { action: RowAction; menu: boolean; onRun: () => void }) {
  const reasonId = useId()
  const reason = typeof action.reason === 'string' && action.reason.length > 0 ? action.reason : undefined
  return (
    <>
      <SchemaButton
        type="button"
        tone={action.tone}
        role={menu ? 'menuitem' : undefined}
        className={cx('lmtq-grid-button', `lmtq-grid-button-${action.tone ?? 'neutral'}`)}
        aria-disabled={action.disabled ? true : undefined}
        aria-describedby={reason ? reasonId : undefined}
        title={reason}
        onClick={(event) => {
          event.stopPropagation()
          if (action.disabled) return
          onRun()
        }}
      >
        <HostText value={action.label} />
      </SchemaButton>
      {reason ? (
        <span id={reasonId} className="lmtq-grid-sr">
          <HostText value={reason} />
        </span>
      ) : null}
    </>
  )
}

function onActionKeys(event: ReactKeyboardEvent<HTMLDivElement>, onOpened: (rowId: string | null) => void) {
  if (event.key === 'Tab') return
  const current = event.currentTarget
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    onOpened(null)
    return
  }
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft' || event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    const buttons = [...current.querySelectorAll('button')]
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (index < 0) return
    event.preventDefault()
    event.stopPropagation()
    const delta = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1
    buttons[index + delta]?.focus()
    return
  }
  if (event.key === 'Enter' || event.key === ' ') event.stopPropagation()
}
