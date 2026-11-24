/**
 * Durations in ms and curves for every transition in the kit. antd's motion tokens and the
 * `--lq-motion-*` variables read them, so a transition never carries its own value.
 */
export const motion = {
  /** Hover, press and focus. */
  fast: 120,
  /** Menus, popovers, drawers and the side panel. */
  mid: 200,
  /** Page-level changes. */
  slow: 280,
  /** Things that enter or change. */
  ease: 'cubic-bezier(0.2, 0, 0, 1)',
  /** Things that leave. */
  easeExit: 'cubic-bezier(0.4, 0, 1, 1)',
} as const;
