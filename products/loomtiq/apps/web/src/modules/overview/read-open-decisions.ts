import type { IntegrationApi } from '@loomtiq/integration/ui';
import type { StockCountApi } from '@loomtiq/inventory/ui';
import type { PurchasingReadApi } from '@loomtiq/purchasing/ui';
import type { QualityReadApi } from '@loomtiq/quality/ui';
import { oldestFirst, type DecisionKind, type OpenDecision } from './open-decisions';

const PAGE_SIZE = 100;
const DECISIONS_SHOWN = 5;

/** The four lists a decision can wait in. Each is left out when the person may not see it. */
export interface DecisionApis {
  lotApi?: Pick<QualityReadApi, 'worklist'>;
  receiptApi?: Pick<PurchasingReadApi, 'inboundBoard'>;
  countApi?: Pick<StockCountApi, 'counts'>;
  postingApi?: Pick<IntegrationApi, 'deliveries'>;
}

interface DecisionPage {
  decisions: OpenDecision[];
  hasMore: boolean;
}

export interface OpenDecisions {
  /** The longest waits of what was read. */
  oldest: OpenDecision[];
  /** A list was longer than the page read, so an older decision may be missing. */
  hasMore: boolean;
  /** The lists that did not load. */
  failed: DecisionKind[];
  /** When it was read, to tell ages from. */
  readAt: number;
}

async function readLots(api: Pick<QualityReadApi, 'worklist'>): Promise<DecisionPage> {
  const page = await api.worklist({ state: 'awaiting_decision', pageSize: PAGE_SIZE });
  return {
    decisions: page.rows.map((row) => ({ kind: 'lot', row })),
    hasMore: page.nextPageToken !== null,
  };
}

async function readReceipts(api: Pick<PurchasingReadApi, 'inboundBoard'>): Promise<DecisionPage> {
  const page = await api.inboundBoard({ stage: 'in_review', pageSize: PAGE_SIZE });
  return {
    decisions: page.rows
      .filter(({ discrepancyCount }) => discrepancyCount > 0)
      .map((row) => ({ kind: 'receipt', row })),
    hasMore: page.nextPageToken !== null,
  };
}

async function readCounts(api: Pick<StockCountApi, 'counts'>): Promise<DecisionPage> {
  const page = await api.counts({ state: 'review', pageSize: PAGE_SIZE });
  return {
    decisions: page.rows
      .filter(({ varianceLineCount }) => (varianceLineCount ?? 0) > 0)
      .map((row) => ({ kind: 'count', row })),
    hasMore: page.nextPageToken !== null,
  };
}

async function readPostings(api: Pick<IntegrationApi, 'deliveries'>): Promise<DecisionPage> {
  // This read has the error queue only, stopped or held, in pages of the server's size.
  const page = await api.deliveries({});
  return {
    decisions: page.rows.map((row) => ({ kind: 'posting', row })),
    hasMore: page.nextPageToken !== null,
  };
}

/** Reads every list given at once. One that fails is named; it throws only when all of them fail. */
export async function readOpenDecisions(apis: DecisionApis): Promise<OpenDecisions> {
  const { lotApi, receiptApi, countApi, postingApi } = apis;
  const reads: { kind: DecisionKind; page: Promise<DecisionPage> }[] = [
    ...(lotApi ? [{ kind: 'lot' as const, page: readLots(lotApi) }] : []),
    ...(receiptApi ? [{ kind: 'receipt' as const, page: readReceipts(receiptApi) }] : []),
    ...(countApi ? [{ kind: 'count' as const, page: readCounts(countApi) }] : []),
    ...(postingApi ? [{ kind: 'posting' as const, page: readPostings(postingApi) }] : []),
  ];
  const answers = await Promise.allSettled(reads.map(({ page }) => page));
  const failed = reads.filter((_, index) => answers[index]?.status === 'rejected');
  if (failed.length === reads.length) {
    const reasons: unknown[] = answers.flatMap((answer) =>
      answer.status === 'rejected' ? [answer.reason] : [],
    );
    throw new AggregateError(reasons, 'None of the lists of open decisions could be loaded.');
  }
  const pages = answers.flatMap((answer) => (answer.status === 'fulfilled' ? [answer.value] : []));
  return {
    oldest: oldestFirst(pages.flatMap(({ decisions }) => decisions)).slice(0, DECISIONS_SHOWN),
    hasMore: pages.some(({ hasMore }) => hasMore),
    failed: failed.map(({ kind }) => kind),
    readAt: Date.now(),
  };
}
