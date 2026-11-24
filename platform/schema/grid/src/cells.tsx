import type { CellView } from './format.js'
import { EMPTY } from './format.js'
import { cx } from './cx.js'
import { PaintBar } from './paint.js'

const TITLE_LIMIT = 200

function titleOf(text: string): string {
  const trimmed = text.trim()
  if (trimmed.length <= TITLE_LIMIT) return trimmed
  return `${trimmed.slice(0, TITLE_LIMIT - 1)}…`
}

export function CellContent({ view }: { view: CellView }) {
  switch (view.kind) {
    case 'empty':
      return <span className="lmtq-grid-muted">{EMPTY}</span>
    case 'number':
    case 'currency':
    case 'count':
      return (
        <span className="lmtq-grid-num" title={titleOf(view.text)}>
          {view.text}
        </span>
      )
    case 'text':
    case 'date':
      return (
        <span className="lmtq-grid-text" title={titleOf(view.text)}>
          {view.text}
        </span>
      )
    case 'link':
      if (!view.href) {
        return (
          <span className="lmtq-grid-text" title={titleOf(view.text)}>
            {view.text}
          </span>
        )
      }
      return (
        <a className="lmtq-grid-link" href={view.href} rel="noopener noreferrer" target="_blank" title={titleOf(view.text)}>
          {view.text}
        </a>
      )
    case 'tags':
      return (
        <span className="lmtq-grid-tags">
          {view.chips.map((chip, index) => (
            <span key={`${chip.text}-${index}`} className={cx('lmtq-grid-tag', `lmtq-grid-tone-${chip.tone}`)}>
              {chip.text}
            </span>
          ))}
          {view.extra > 0 ? <span className="lmtq-grid-tag-more">+{view.extra}</span> : null}
        </span>
      )
    case 'badge':
      return (
        <span className={cx('lmtq-grid-badge', `lmtq-grid-tone-${view.tone}`)}>
          <span className="lmtq-grid-badge-dot" aria-hidden="true" />
          {view.text}
        </span>
      )
    case 'confidence':
      return (
        <span className="lmtq-grid-confidence">
          <span className="lmtq-grid-confidence-track" aria-hidden="true">
            <PaintBar percent={view.ratio * 100} className={cx('lmtq-grid-confidence-bar', `lmtq-grid-confidence-${view.level}`)} />
          </span>
          <span>{view.text}</span>
        </span>
      )
    case 'confidence-warn':
      return (
        <span className="lmtq-grid-warn" title={titleOf(`${view.text} out of range`)}>
          <span aria-hidden="true">!</span> {view.text} <span className="lmtq-grid-sr">out of range</span>
        </span>
      )
    case 'lookup':
      if (view.state === 'loading') {
        return <span className="lmtq-grid-skeleton" aria-hidden="true" />
      }
      if (view.state === 'missing') {
        return (
          <span className="lmtq-grid-lookup-missing">
            {view.text} <span className="lmtq-grid-warn">not found</span>
          </span>
        )
      }
      if (view.state === 'error') {
        return (
          <span className="lmtq-grid-lookup-missing">
            {view.text} <span className="lmtq-grid-warn">Couldn't load the label</span>
          </span>
        )
      }
      if (view.state === 'unconfigured') {
        return <span className="lmtq-grid-warn">Lookup not configured</span>
      }
      return <span className="lmtq-grid-text">{view.text}</span>
    case 'invalid':
      return <span className="lmtq-grid-warn">{view.text}</span>
    case 'unknown':
      return (
        <span className="lmtq-grid-text">
          {view.text} <span className="lmtq-grid-warn">display {view.display} not available</span>
        </span>
      )
    default:
      return <span className="lmtq-grid-muted">{EMPTY}</span>
  }
}
