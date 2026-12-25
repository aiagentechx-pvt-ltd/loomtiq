import { useCallback, useEffect, useRef, useState } from 'react';
import type { CountAccuracy } from '@loomtiq/contracts';
import type { InventoryMeasuresApi } from './measures-api';

export type StockHealthApi = Pick<
  InventoryMeasuresApi,
  'stockMeasures' | 'stockAge' | 'idleStock' | 'zoneFill'
>;
export type CountAccuracyApi = Pick<InventoryMeasuresApi, 'countAccuracy'>;

type PartRead<Value> = { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; value: Value };

export interface HealthPart<Value> {
  readonly read: PartRead<Value>;
  /** Reads this part again, and only this one. */
  readonly retry: () => void;
}

/** One read with its own loading, failed and ready state. Wrap `load` in `useCallback`. */
function useHealthPart<Value>(load: () => Promise<Value>): HealthPart<Value> {
  const [read, setRead] = useState<PartRead<Value>>({ kind: 'loading' });
  const latestRead = useRef(0);

  const retry = useCallback(() => {
    latestRead.current += 1;
    const thisRead = latestRead.current;
    const settle = (settled: PartRead<Value>) => {
      if (thisRead === latestRead.current) {
        setRead(settled);
      }
    };
    setRead({ kind: 'loading' });
    load().then(
      (value) => {
        settle({ kind: 'ready', value });
      },
      () => {
        settle({ kind: 'failed' });
      },
    );
  }, [load]);

  useEffect(retry, [retry]);
  return { read, retry };
}

/**
 * The reads of the stock health page and the idle days chosen on it. The page's header, its cards
 * and its file take their figures from here. `countApi` is left out for a person who may not see
 * stock counts.
 */
export function useStockHealth(stockApi: StockHealthApi, countApi?: CountAccuracyApi) {
  const [chosenDays, setChosenDays] = useState<number>();
  const [dayChoices, setDayChoices] = useState<readonly number[]>([]);
  const stockAge = useHealthPart(useCallback(() => stockApi.stockAge(), [stockApi]));
  const zoneFill = useHealthPart(useCallback(() => stockApi.zoneFill(), [stockApi]));
  const stockMeasures = useHealthPart(useCallback(() => stockApi.stockMeasures(), [stockApi]));
  const idleStock = useHealthPart(
    useCallback(async () => {
      const idle = await stockApi.idleStock({ days: chosenDays });
      // Kept, so that the choice stays on the page while other days are read.
      setDayChoices(idle.dayChoices);
      return idle;
    }, [stockApi, chosenDays]),
  );
  const countAccuracy = useHealthPart(
    useCallback(
      (): Promise<CountAccuracy | null> => countApi?.countAccuracy() ?? Promise.resolve(null),
      [countApi],
    ),
  );
  const idleDays =
    chosenDays ?? (idleStock.read.kind === 'ready' ? idleStock.read.value.days : null);
  const parts = { stockAge, zoneFill, stockMeasures, idleStock, countAccuracy };
  return {
    ...parts,
    canSeeCounts: countApi !== undefined,
    dayChoices,
    idleDays,
    chooseDays: setChosenDays,
    /** False while a part still loads: the file would miss it. */
    isComplete: Object.values(parts).every(({ read }) => read.kind !== 'loading'),
  };
}

export type StockHealth = ReturnType<typeof useStockHealth>;
