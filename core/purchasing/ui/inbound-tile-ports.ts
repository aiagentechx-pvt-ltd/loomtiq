/**
 * Reads one count that belongs to another module, such as the vehicles on site at the gate or the
 * units awaiting put-away. The host supplies it, so purchasing imports neither module.
 */
export type TileCountSource = () => Promise<number>;

/** What a tile fed by a `TileCountSource` shows. `not_connected` means the host gave no source. */
export type TileCountState =
  | { kind: 'not_connected' }
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; count: number };
