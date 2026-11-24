import type { FormAnnotation } from './types.js'

/** Annotation text is host data. Callers render the return value as React text. */
export function plainAnnotation(value: string): string {
  return value
}

function noteTone(tone: FormAnnotation['tone']): 'info' | 'warn' | 'error' {
  if (tone === 'warn' || tone === 'error') return tone
  return 'info'
}

export function LineNotes({
  notes,
  ids,
  onActivate,
}: {
  notes: readonly FormAnnotation[]
  ids: readonly string[]
  onActivate?: (annotation: FormAnnotation) => void
}) {
  if (notes.length === 0) return null
  return (
    <>
      {notes.map((note, index) => (
        <LineNote key={ids[index] ?? index} note={note} id={ids[index] ?? `note-${index}`} onActivate={onActivate} />
      ))}
    </>
  )
}

function LineNote({
  note,
  id,
  onActivate,
}: {
  note: FormAnnotation
  id: string
  onActivate?: (annotation: FormAnnotation) => void
}) {
  const tone = noteTone(note.tone)
  const body = (
    <>
      <NoteIcon />
      {note.source === undefined ? null : <span className="lmtq-form-note-source">{plainAnnotation(note.source)}</span>}
      <span className="lmtq-form-note-text">{plainAnnotation(note.text)}</span>
    </>
  )
  if (onActivate) {
    return (
      <button type="button" id={id} className={`lmtq-form-cell-note lmtq-form-note-${tone}`} onClick={() => onActivate(note)}>
        {body}
      </button>
    )
  }
  return (
    <p id={id} tabIndex={0} className={`lmtq-form-cell-note lmtq-form-note-${tone}`}>
      {body}
    </p>
  )
}

function NoteIcon() {
  return (
    <span className="lmtq-form-note-icon">
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle cx="8" cy="8" r="6.25" />
        <path d="M8 5v4" />
        <path d="M8 11.2h.01" />
      </svg>
    </span>
  )
}
