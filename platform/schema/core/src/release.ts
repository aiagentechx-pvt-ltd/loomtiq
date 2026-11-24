/** JSON format version written by the schema packages. */
export const FORMAT_VERSION = 1 as const

/**
 * Format 1 is released. Documents may still omit `x-loomtiq` / `ui:loomtiq`; those are
 * treated as version 1. Migrations between released versions are not in this package.
 */
export const FORMAT_RELEASED = true as const
