import type { IntegrationBacklog } from '@loomtiq/contracts';

/**
 * Reads one count that belongs to another module, such as the vehicles on site at the gate or the
 * units awaiting put-away. The host supplies it, so purchasing imports neither module.
 */
export type TileCountSource = () => Promise<number>;

/** Passed in place of a source when the user may not read the figure. The source exists; it is not offered to them. */
export const NO_ACCESS = 'no_access';

/** What the host gives a tile: a source, `NO_ACCESS`, or nothing when no source is wired. */
export type TileSource = TileCountSource | typeof NO_ACCESS;

/** What a tile fed by a `TileSource` shows. `not_connected` means the host gave nothing. */
export type TileCountState =
  | { kind: 'not_connected' }
  | { kind: 'no_access' }
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; count: number };

/**
 * How the documents of the branch stand with the connected system. The host reads it once for every
 * place that shows it, so it gives the state and not a source.
 */
export type PostingState =
  | { kind: 'not_connected' }
  | { kind: 'no_access' }
  | { kind: 'loading' }
  | { kind: 'failed'; onRetry: () => void }
  | { kind: 'ready'; backlog: Pick<IntegrationBacklog, 'failed' | 'pending'> };

/** What a place shows when the host says nothing about postings. */
export const NOT_CONNECTED: PostingState = { kind: 'not_connected' };
