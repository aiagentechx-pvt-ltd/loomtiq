import { inboundStages, type InboundBoardQuery, type InboundStage } from '@loomtiq/contracts';
import type { InboundFilterValues } from './inbound-filters';

const BOARD_PAGE_SIZE = 50;

/** Open stages: every inbound stage except confirmed. Built from the contract list. */
export const openInboundStages: readonly InboundStage[] = inboundStages.filter(
  (stage) => stage !== 'confirmed',
);

export type InboundTabKey = 'active' | 'in_transit' | 'next_7_days' | 'history';

export interface InboundTab {
  key: InboundTabKey;
  /** Stages the board asks for when no Stage filter is chosen. */
  stages: readonly InboundStage[];
  arrivalWindow?: 'next_7_days';
  /** Stages the Stage filter offers; empty hides the filter. */
  stageOptions: readonly InboundStage[];
  /** A slot tab has no data yet: the board asks for nothing and says so in words. */
  isSlot: boolean;
  /** The summary total this tab shows as its count; null for a tab with no count. */
  countField: 'activeTotal' | 'nextSevenDaysTotal' | null;
  emptyTitleKey:
    | 'purchasing.empty.nothingYet'
    | 'purchasing.empty.inTransit'
    | 'purchasing.empty.next7Days'
    | 'purchasing.empty.history';
}

/** Read-only tab table for the inbound board. */
export const inboundTabs: readonly InboundTab[] = [
  {
    key: 'active',
    stages: openInboundStages,
    stageOptions: openInboundStages,
    isSlot: false,
    countField: 'activeTotal',
    emptyTitleKey: 'purchasing.empty.nothingYet',
  },
  {
    key: 'in_transit',
    stages: [],
    stageOptions: [],
    isSlot: true,
    countField: null,
    emptyTitleKey: 'purchasing.empty.inTransit',
  },
  {
    key: 'next_7_days',
    stages: openInboundStages,
    arrivalWindow: 'next_7_days',
    stageOptions: openInboundStages,
    isSlot: false,
    countField: 'nextSevenDaysTotal',
    emptyTitleKey: 'purchasing.empty.next7Days',
  },
  {
    key: 'history',
    stages: ['confirmed'],
    stageOptions: [],
    isSlot: false,
    countField: null,
    emptyTitleKey: 'purchasing.empty.history',
  },
];

export function isInboundTabKey(value: string): value is InboundTabKey {
  return inboundTabs.some((tab) => tab.key === value);
}

export function inboundTabOf(key: InboundTabKey): InboundTab {
  const tab = inboundTabs.find((entry) => entry.key === key);
  if (!tab) {
    throw new Error(`Unknown inbound tab: ${key}`);
  }
  return tab;
}

/**
 * Builds the board query for a tab and filter values.
 * Never sends `stage`; a Stage choice becomes `stages: [chosen]`.
 * On Next 7 days, dates are omitted so a window never travels with dates.
 */
export function boardQuery(
  tabKey: InboundTabKey,
  filters: InboundFilterValues,
  pageToken: string | undefined,
): InboundBoardQuery {
  const tab = inboundTabOf(tabKey);
  const search = filters.search.trim();
  const stages = filters.stage === '' ? [...tab.stages] : [filters.stage];
  const hideDates = tab.arrivalWindow !== undefined;
  return {
    pageSize: BOARD_PAGE_SIZE,
    stages,
    ...(filters.supplierId === '' ? {} : { supplierId: filters.supplierId }),
    ...(search === '' ? {} : { search }),
    ...(tab.arrivalWindow === undefined ? {} : { arrivalWindow: tab.arrivalWindow }),
    ...(hideDates || filters.arrivalFrom === '' ? {} : { arrivalFrom: filters.arrivalFrom }),
    ...(hideDates || filters.arrivalTo === '' ? {} : { arrivalTo: filters.arrivalTo }),
    ...(pageToken === undefined ? {} : { pageToken }),
  };
}
