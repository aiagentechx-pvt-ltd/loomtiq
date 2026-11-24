import { Glyph, type GlyphName } from './glyph';

/** How many identity colours an avatar can take (`--lq-avatar-1` to `-6`). */
export const AVATAR_TONES = 6;

/** A stable colour, 1 to 6, for a person: FNV-1a over their id, so it never changes between visits. */
export function avatarTone(seed: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < seed.length; i += 1) {
    hash ^= seed.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return ((hash >>> 0) % AVATAR_TONES) + 1;
}

export interface AvatarProps {
  /** One or two letters. */
  initials: string;
  /**
   * The person's id (or employee code). With it the avatar takes the person's identity colour;
   * without it, it stays the neutral circle.
   */
  seed?: string;
  size?: 'small' | 'large' | 32 | 36;
  /** A small glyph at the bottom right, for the kind of task the person is listed for. */
  badge?: GlyphName;
}

/** A person's initials. Decorative: the name beside it is what a screen reader reads. */
export function Avatar({ initials, seed, size, badge }: AvatarProps) {
  return (
    <span
      className="lq-avatar"
      aria-hidden="true"
      data-size={size === undefined ? undefined : String(size)}
      data-tone={seed === undefined ? undefined : String(avatarTone(seed))}
    >
      {initials}
      {badge ? (
        <span className="lq-avatar-badge">
          <Glyph name={badge} />
        </span>
      ) : null}
    </span>
  );
}
