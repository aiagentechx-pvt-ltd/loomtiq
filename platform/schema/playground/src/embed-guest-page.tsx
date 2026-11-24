import { originAllowed } from '@loomtiq/schema-core'
import { EmbedGuest } from '@loomtiq/schema-designer/embed'

/**
 * Parents allowed to frame this guest. Build-time config only.
 * A `?parent=` hint is not an allow-list entry.
 */
const EMBED_PARENT_ORIGINS = ['http://127.0.0.1:4176', 'http://127.0.0.1:4173'] as const

export function EmbedGuestPage() {
  const hinted = new URLSearchParams(window.location.search).get('parent')
  if (hinted === null || !originAllowed(hinted, EMBED_PARENT_ORIGINS)) {
    return <p role="alert">This parent origin is not allowed to embed the form.</p>
  }
  return <EmbedGuest parentOrigin={hinted} allowOrigins={EMBED_PARENT_ORIGINS} />
}
