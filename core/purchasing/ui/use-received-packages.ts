import { useEffect, useRef, useState, type RefObject } from 'react';
import type {
  PackageIssueReasons,
  PackageWeightReasons,
  ReceivedPackages,
} from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/ui/shell';
import { isBeyondTolerance, type ReceivedPackageRow } from './package-weight-row';
import type { PurchasingReceivingApi } from './purchasing-read-api';
import {
  useFlagPackageIssue,
  type DraftPackageIssues,
  type FlagPackageIssue,
} from './use-flag-package-issue';
import { usePackageScan, type PackageScan } from './use-package-scan';
import { useWeighPackage, type WeighPackage } from './use-weigh-package';

type PackageFilter = 'all' | 'not_weighed' | 'beyond';

export const packageFilterOrder = [
  'all',
  'not_weighed',
  'beyond',
] as const satisfies readonly PackageFilter[];

export const packageFilterWords = {
  all: 'purchasing.packages.filter.all',
  not_weighed: 'purchasing.packages.filter.notWeighed',
  beyond: 'purchasing.packages.filter.beyond',
} as const satisfies Record<PackageFilter, MessageKey>;

type PackagesState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | {
      kind: 'ready';
      packages: ReceivedPackages;
      reasons: PackageWeightReasons['rows'];
      /** Null when they could not be read: the packages can still be weighed. */
      issueReasons: PackageIssueReasons['rows'] | null;
    };

const matchesFilter = {
  all: () => true,
  not_weighed: (row: ReceivedPackageRow) => row.weighing === null,
  beyond: isBeyondTolerance,
} as const satisfies Record<PackageFilter, (row: ReceivedPackageRow) => boolean>;

const noRows: readonly ReceivedPackageRow[] = [];

/** Loads again when the receipt is confirmed, so the list shows what was posted, and on `reload`. */
function usePackages(
  api: PurchasingReceivingApi,
  goodsReceiptId: string | null,
  confirmed: boolean,
): { state: PackagesState; reload: () => void } {
  const [state, setState] = useState<PackagesState>({ kind: 'loading' });
  const [loadCount, setLoadCount] = useState(0);
  useEffect(() => {
    if (goodsReceiptId === null) return undefined;
    let stale = false;
    Promise.all([
      api.receivedPackages(goodsReceiptId),
      api.packageWeightReasons(),
      api.packageIssueReasons().catch(() => null),
    ]).then(
      ([packages, reasons, issueReasons]) => {
        if (stale) return;
        setState(
          packages
            ? {
                kind: 'ready',
                packages,
                reasons: reasons.rows,
                issueReasons: issueReasons?.rows ?? null,
              }
            : { kind: 'failed' },
        );
      },
      () => {
        if (!stale) setState({ kind: 'failed' });
      },
    );
    return () => {
      stale = true;
    };
  }, [api, goodsReceiptId, confirmed, loadCount]);
  return { state, reload: () => setLoadCount((count) => count + 1) };
}

export interface ReceivedPackagesView {
  state: PackagesState;
  filter: PackageFilter;
  setFilter: (filter: PackageFilter) => void;
  /** How many packages each filter shows, for its tab. */
  filterCounts: Record<PackageFilter, number>;
  /** The packages the current filter shows. */
  shown: readonly ReceivedPackageRow[];
  scan: PackageScan;
  weighing: WeighPackage;
  flagging: FlagPackageIssue;
  /** Put on the element that holds the scan box: after a weighing its input takes focus again. */
  scanRegion: RefObject<HTMLDivElement | null>;
}

/**
 * The receipt's packages with the filter, the scan, the weighing and the flagging, so one screen can draw the
 * scan box and the package table in different places. Reads nothing until there is a draft.
 */
export function useReceivedPackages(args: {
  api: PurchasingReceivingApi;
  /** Null until the first save or Start unloading creates the draft. */
  goodsReceiptId: string | null;
  confirmed: boolean;
  issues: DraftPackageIssues;
}): ReceivedPackagesView {
  const { state, reload } = usePackages(args.api, args.goodsReceiptId, args.confirmed);
  const [filter, setFilter] = useState<PackageFilter>('all');
  const scanRegion = useRef<HTMLDivElement>(null);
  const rows = state.kind === 'ready' ? state.packages.rows : noRows;
  const scan = usePackageScan(rows, () => setFilter('all'));
  const weighing = useWeighPackage({
    api: args.api,
    goodsReceiptId: args.goodsReceiptId,
    rows,
    onRecorded: () => {
      reload();
      scanRegion.current?.querySelector('input')?.focus();
    },
  });
  const flagging = useFlagPackageIssue(args);
  return {
    state,
    filter,
    setFilter,
    filterCounts: {
      all: rows.filter(matchesFilter.all).length,
      not_weighed: rows.filter(matchesFilter.not_weighed).length,
      beyond: rows.filter(matchesFilter.beyond).length,
    },
    shown: rows.filter(matchesFilter[filter]),
    scan,
    weighing,
    flagging,
    scanRegion,
  };
}
