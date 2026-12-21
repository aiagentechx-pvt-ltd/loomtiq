import { useEffect, useRef, useState } from 'react';
import {
  NO_ACCESS,
  type TileCountSource,
  type TileCountState,
  type TileSource,
} from './inbound-tile-ports';

type LoadedCount = Exclude<TileCountState, { kind: 'not_connected' | 'no_access' }>;

/**
 * Loads one tile's count from the host's source. A failing source only fails its own tile, and no
 * source at all is "not connected", never an error. A user without the right gets "no access" and
 * no request.
 */
export function useTileCount(tileSource: TileSource | undefined): TileCountState {
  const source: TileCountSource | undefined =
    typeof tileSource === 'function' ? tileSource : undefined;
  const [loaded, setLoaded] = useState<LoadedCount>({ kind: 'loading' });
  // The host may pass a new function on each render; being connected is what asks, once.
  const sourceRef = useRef(source);
  sourceRef.current = source;
  const isConnected = source !== undefined;

  useEffect(() => {
    if (!isConnected) {
      return undefined;
    }
    let isStale = false;
    // Starting in a promise turns a source that throws at once into a failed tile.
    Promise.resolve()
      .then(() => sourceRef.current?.())
      .then(
        (count) => {
          if (!isStale && count !== undefined) {
            setLoaded({ kind: 'ready', count });
          }
        },
        () => {
          if (!isStale) {
            setLoaded({ kind: 'failed' });
          }
        },
      );
    return () => {
      isStale = true;
    };
  }, [isConnected]);

  if (tileSource === NO_ACCESS) {
    return { kind: 'no_access' };
  }
  return !isConnected ? { kind: 'not_connected' } : loaded;
}
