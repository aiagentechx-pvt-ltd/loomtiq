import { useCallback, useState } from 'react';
import { useLoaded } from '@loomtiq/ui/form';
import type { SupplierQualityApi } from './supplier-quality-api';

export interface QualityPart<Value> {
  readonly read: ReturnType<typeof useLoaded<Value>>;
  /** Reads this part again, and only this one. */
  readonly retry: () => void;
}

/** `useLoaded` with a retry of its own. Wrap `load` in `useCallback`. */
function useQualityPart<Value>(load: () => Promise<Value>): QualityPart<Value> {
  const [attempt, setAttempt] = useState(0);
  const read = useLoaded(
    useCallback(() => {
      void attempt; // A new attempt makes a new function, so `useLoaded` reads again.
      return load();
    }, [attempt, load]),
  );
  return {
    read,
    retry: () => {
      setAttempt((previous) => previous + 1);
    },
  };
}

export interface SupplierQualityInput {
  readonly api: SupplierQualityApi;
  /** The filters, kept by the page. Without a supplier the figures are those of every one. */
  readonly months: number;
  readonly supplierId?: string;
  readonly onMonthsChange: (months: number) => void;
  readonly onSupplierChange: (supplierId: string | undefined) => void;
}

/**
 * The reads of the supplier quality page. Its header, its cards and its file take their figures
 * from here, so they always show the same ones.
 */
export function useSupplierQuality({ api, months, supplierId, ...changes }: SupplierQualityInput) {
  const suppliers = useQualityPart(
    useCallback(() => api.supplierQuality({ months }), [api, months]),
  );
  const trend = useQualityPart(
    useCallback(() => api.qualityTrend({ months, supplierId }), [api, months, supplierId]),
  );
  return {
    ...changes,
    months,
    supplierId,
    suppliers,
    trend,
    /** False while a part still loads: the file would miss it. */
    isComplete: suppliers.read.kind !== 'loading' && trend.read.kind !== 'loading',
  };
}

export type SupplierQualityReport = ReturnType<typeof useSupplierQuality>;
