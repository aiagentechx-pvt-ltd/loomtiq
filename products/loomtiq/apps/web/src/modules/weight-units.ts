import { useCallback, useEffect, useState } from 'react';
import { z } from 'zod';
import { unitLookupSchema } from '@loomtiq/contracts';
import { BASE_UNITS } from '@loomtiq/quantity';

const UNIT_LOOKUP_PATH = '/master-data/reference/lookups/units';
const UNIT_LOOKUP_PAGE_SIZE = 100;
const WEIGHT_DIMENSION = 'mass';

const unitLookupEnvelope = z.object({ ['data']: unitLookupSchema });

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
    const query = new URLSearchParams({
      dimension: WEIGHT_DIMENSION,
      pageSize: String(UNIT_LOOKUP_PAGE_SIZE),
    });
    void fetch(`${UNIT_LOOKUP_PATH}?${query.toString()}`, { credentials: 'same-origin' })
      .then((response) => {
        if (!response.ok) {
          throw new Error(`GET ${UNIT_LOOKUP_PATH} answered ${String(response.status)}`);
        }
        return response.json();
      })
      .then((body) => {
        if (cancelled) return;
        const lookup = unitLookupEnvelope.parse(body);
        setLoad({
          kind: 'ready',
          units: baseUnitFirst(
            lookup['data'].rows.filter((unit) => unit.dimension === WEIGHT_DIMENSION),
          ).map(({ code, name, decimals }) => ({ code, name, decimals })),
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
