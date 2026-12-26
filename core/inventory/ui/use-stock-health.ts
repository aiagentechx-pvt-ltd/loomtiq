import { useCallback, useState } from 'react';
import type { CountAccuracy, IdleStock } from '@loomtiq/contracts';
import { useLoaded } from '@loomtiq/ui/form';
import { IdleDaysRefusedError, type InventoryMeasuresApi } from './measures-api';
import { offeredIdleDays } from './stock-health-figures';

type StockHealthApi = Pick<
  InventoryMeasuresApi,
  'stockMeasures' | 'stockAge' | 'idleStock' | 'zoneFill'
>;
type CountAccuracyApi = Pick<InventoryMeasuresApi, 'countAccuracy'>;

export interface HealthPart<Value> {
  readonly read: ReturnType<typeof useLoaded<Value>>;
  /** Reads this part again, and only this one. */
  readonly retry: () => void;
}

/** `useLoaded` with a retry of its own. Wrap `load` in `useCallback`. */
function useHealthPart<Value>(load: () => Promise<Value>): HealthPart<Value> {
  const [attempt, setAttempt] = useState(0);
  const loadAttempt = useCallback(() => {
    void attempt; // A new attempt makes a new function, so `useLoaded` reads again.
    return load();
  }, [load, attempt]);
  const retry = () => {
    setAttempt((previous) => previous + 1);
  };
  return { read: useLoaded(loadAttempt), retry };
}

/** Stands in without a `countApi`, because a hook cannot be left out. It is never shown. */
const noCounts: CountAccuracy = { months: [] };

/** The days can come from an old address and be offered no more: the pack's first choice is read then. */
async function readIdleStock(api: StockHealthApi, days: number | undefined): Promise<IdleStock> {
  try {
    return await api.idleStock({ days });
  } catch (error) {
    if (error instanceof IdleDaysRefusedError) {
      return api.idleStock({});
    }
    throw error;
  }
}

export interface StockHealthInput {
  readonly stockApi: StockHealthApi;
  /** Left out for a person who may not see stock counts: their page has no accuracy. */
  readonly countApi?: CountAccuracyApi;
  /** The days without a movement, kept by the page. Without them the server takes the pack's first choice. */
  readonly chosenDays?: number;
  readonly onDaysChange: (days: number) => void;
}

/**
 * The reads of the stock health page. The page's header, its cards and its file take their figures
 * from here, so they always show the same ones. A new API object reads everything again.
 */
export function useStockHealth({ stockApi, countApi, chosenDays, onDaysChange }: StockHealthInput) {
  const [dayChoices, setDayChoices] = useState<readonly number[]>([]);
  const stockAge = useHealthPart(useCallback(() => stockApi.stockAge(), [stockApi]));
  const zoneFill = useHealthPart(useCallback(() => stockApi.zoneFill(), [stockApi]));
  const stockMeasures = useHealthPart(useCallback(() => stockApi.stockMeasures(), [stockApi]));
  const idleStock = useHealthPart(
    useCallback(async () => {
      const idle = await readIdleStock(stockApi, chosenDays);
      // Kept, so that the choice stays on the page while other days are read.
      setDayChoices(idle.dayChoices);
      return idle;
    }, [stockApi, chosenDays]),
  );
  const accuracyRead = useHealthPart(
    useCallback(() => countApi?.countAccuracy() ?? Promise.resolve(noCounts), [countApi]),
  );
  const reads = [stockAge, zoneFill, stockMeasures, idleStock, accuracyRead];
  return {
    stockAge,
    zoneFill,
    stockMeasures,
    idleStock,
    countAccuracy: countApi === undefined ? null : accuracyRead,
    dayChoices,
    /** Those of the answer once it is there, because they can differ from the days asked for. */
    idleDays:
      idleStock.read.kind === 'ready'
        ? offeredIdleDays(idleStock.read.value)
        : (chosenDays ?? null),
    onDaysChange,
    /** False while a part still loads: the file would miss it. */
    isComplete: reads.every(({ read }) => read.kind !== 'loading'),
  };
}

export type StockHealth = ReturnType<typeof useStockHealth>;
