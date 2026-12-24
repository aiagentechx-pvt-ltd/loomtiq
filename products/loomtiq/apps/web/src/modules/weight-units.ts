import { useCallback, useEffect, useState } from 'react';
import { BASE_UNITS } from '@loomtiq/quantity';
import { readUnitPage } from './unit-lookup';

const WEIGHT_DIMENSION = 'mass';

/** The mass base unit leads, because the weight fields default to the first unit; the rest keep the catalogue's order. */
function baseUnitFirst<Unit extends { standardCode: string }>(units: readonly Unit[]): Unit[] {
  const baseUnit = BASE_UNITS.mass;
  return [
    ...units.filter((unit) => unit.standardCode === baseUnit),
    ...units.filter((unit) => unit.standardCode !== baseUnit),
  ];
}

interface WeightUnit {
  code: string;
  name: string;
  /** Decimal places a weight in the unit may carry. */
  decimals: number;
}

type WeightUnitsLoad =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; units: readonly WeightUnit[] };

/**
 * The mass units of the unit catalogue. A failed read keeps a screen's weight fields off, and
 * `retry` reads again without going back to `loading`, so the form and what was typed stay.
 */
export function useWeightUnits(): { load: WeightUnitsLoad; retry: () => void } {
  const [load, setLoad] = useState<WeightUnitsLoad>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => {
    setAttempt((count) => count + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void readUnitPage({ dimension: WEIGHT_DIMENSION })
      .then(({ rows }) => {
        if (cancelled) return;
        setLoad({
          kind: 'ready',
          units: baseUnitFirst(rows.filter((unit) => unit.dimension === WEIGHT_DIMENSION)).map(
            ({ code, name, decimals }) => ({ code, name, decimals }),
          ),
        });
      })
      // Weights are optional on every screen that asks for them, so a failed read leaves the fields off.
      .catch(() => {
        if (!cancelled) setLoad({ kind: 'failed' });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  return { load, retry };
}
