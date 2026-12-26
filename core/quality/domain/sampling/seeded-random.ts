/** Draws a whole number from 0 up to, not including, `bound`. */
export type SeededRandom = (bound: number) => number;

const UINT32_RANGE = 2 ** 32;

/** The 32-bit hash xmur3 of a text, to start the generator with. */
function hashOf(seed: string): number {
  let hash = 1779033703 ^ seed.length;
  for (let index = 0; index < seed.length; index += 1) {
    hash = Math.imul(hash ^ seed.charCodeAt(index), 3432918353);
    hash = (hash << 13) | (hash >>> 19);
  }
  hash = Math.imul(hash ^ (hash >>> 16), 2246822507);
  hash = Math.imul(hash ^ (hash >>> 13), 3266489909);
  return (hash ^ (hash >>> 16)) >>> 0;
}

/** The generator mulberry32. The same seed gives the same draws, so a retried command picks the same units. */
export function seededRandom(seed: string): SeededRandom {
  let state = hashOf(seed);
  return (bound) => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    const draw = (mixed ^ (mixed >>> 14)) >>> 0;
    return Math.floor((draw / UINT32_RANGE) * bound);
  };
}
