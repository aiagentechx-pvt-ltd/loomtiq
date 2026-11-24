/**
 * Host copy is text. Labels, reasons, and confirm sentences are never parsed as HTML.
 */
export function hostPlainText(value: unknown): string {
  if (typeof value !== 'string') return ''
  return value
}

export function HostText({ value }: { value: unknown }) {
  const text = hostPlainText(value)
  return <span className="lmtq-grid-host-text">{text}</span>
}
