export const TAG_TONES = ['indigo', 'green', 'red', 'amber', 'blue', 'purple', 'teal', 'rose'] as const

export type TagTone = (typeof TAG_TONES)[number] | 'neutral'

const TONE_SET = new Set<string>([...TAG_TONES, 'neutral'])

/** FNV-1a over the trimmed, default-lowercased text. Stable across sessions. */
export function autoTone(value: string): (typeof TAG_TONES)[number] {
  const text = value.trim().toLowerCase()
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return TAG_TONES[(hash >>> 0) % TAG_TONES.length] ?? 'indigo'
}

export function knownTone(value: string | undefined): TagTone | undefined {
  if (value && TONE_SET.has(value)) return value as TagTone
  return undefined
}
