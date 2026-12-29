import { describe, expect, it } from 'vitest';
import { inboundBoardQuerySchema } from '@loomtiq/contracts';
import { noInboundFilters, type InboundFilterValues } from './inbound-filters';
import { boardQuery, inboundTabOf, inboundTabs, openInboundStages } from './inbound-tabs';
import { inboundTabCount, type InboundSummaryState } from './use-inbound-summary';

describe('inbound tabs', () => {
  it('PUR-T01e TC1 Active sends the open stages with no window', () => {
    const query = boardQuery('active', noInboundFilters, undefined);
    expect(query.stages).toEqual(['expected', 'unloading', 'in_review', 'part_received']);
    expect(query.arrivalWindow).toBeUndefined();
    expect(query.stage).toBeUndefined();
    expect(openInboundStages).toEqual(['expected', 'unloading', 'in_review', 'part_received']);
  });

  it('PUR-T01e TC1 Next 7 days sends the open stages and the window', () => {
    const query = boardQuery('next_7_days', noInboundFilters, undefined);
    expect(query.stages).toEqual(['expected', 'unloading', 'in_review', 'part_received']);
    expect(query.arrivalWindow).toBe('next_7_days');
    expect(query.stage).toBeUndefined();
  });

  it('PUR-T01e TC1 History sends confirmed only', () => {
    const query = boardQuery('history', noInboundFilters, undefined);
    expect(query.stages).toEqual(['confirmed']);
    expect(query.arrivalWindow).toBeUndefined();
    expect(query.stage).toBeUndefined();
  });

  it('PUR-T01e TC1 Stage options are open stages on Active and Next 7 days, and none on History', () => {
    expect(inboundTabOf('active').stageOptions).toEqual(openInboundStages);
    expect(inboundTabOf('next_7_days').stageOptions).toEqual(openInboundStages);
    expect(inboundTabOf('history').stageOptions).toEqual([]);
  });

  it('PUR-T01e TC1 no query ever has stage, and each tab combination parses', () => {
    const combinations: {
      tab: (typeof inboundTabs)[number]['key'];
      filters: InboundFilterValues;
    }[] = [];
    for (const tab of inboundTabs.filter((entry) => !entry.isSlot)) {
      combinations.push({ tab: tab.key, filters: noInboundFilters });
      combinations.push({
        tab: tab.key,
        filters: { ...noInboundFilters, search: 'PO-1' },
      });
      if (tab.stageOptions[0] !== undefined) {
        combinations.push({
          tab: tab.key,
          filters: { ...noInboundFilters, stage: tab.stageOptions[0] },
        });
      }
      if (tab.arrivalWindow === undefined) {
        combinations.push({
          tab: tab.key,
          filters: {
            ...noInboundFilters,
            arrivalFrom: '2026-12-01',
            arrivalTo: '2026-12-15',
          },
        });
      }
    }
    for (const { tab, filters } of combinations) {
      const query = boardQuery(tab, filters, undefined);
      expect(query.stage, JSON.stringify(query)).toBeUndefined();
      expect(inboundBoardQuerySchema.safeParse(query).success, JSON.stringify(query)).toBe(true);
    }
  });

  it('PUR-T01e TC2 Next 7 days drops dates; Active with Unloading sends that stage only', () => {
    const withDates: InboundFilterValues = {
      ...noInboundFilters,
      arrivalFrom: '2026-12-01',
      arrivalTo: '2026-12-20',
    };
    const nextWeek = boardQuery('next_7_days', withDates, undefined);
    expect(nextWeek.arrivalFrom).toBeUndefined();
    expect(nextWeek.arrivalTo).toBeUndefined();
    expect(nextWeek.arrivalWindow).toBe('next_7_days');

    const unloading = boardQuery('active', { ...noInboundFilters, stage: 'unloading' }, undefined);
    expect(unloading.stages).toEqual(['unloading']);
    expect(unloading.stage).toBeUndefined();
  });

  it('#2117 TC2 the Stage filter asks for the part received deliveries alone', () => {
    expect(inboundTabOf('active').stageOptions.slice(-2)).toEqual(['in_review', 'part_received']);
    const query = boardQuery('active', { ...noInboundFilters, stage: 'part_received' }, undefined);
    expect(query.stages).toEqual(['part_received']);
  });

  it('#748 TC1 the tabs run Active, In transit, Next 7 days, History, and only In transit is a slot', () => {
    expect(inboundTabs.map((tab) => tab.key)).toEqual([
      'active',
      'in_transit',
      'next_7_days',
      'history',
    ]);
    expect(inboundTabs.filter((tab) => tab.isSlot).map((tab) => tab.key)).toEqual(['in_transit']);
    expect(inboundTabOf('in_transit').emptyTitleKey).toBe('purchasing.empty.inTransit');
  });

  it('#748 TC1 Active and Next 7 days count from the summary totals; In transit and History have none', () => {
    const summary: InboundSummaryState = {
      kind: 'ready',
      value: {
        businessDate: '2026-12-09',
        expectedToday: 1,
        overdue: 0,
        unloading: 2,
        openGoodsReceipts: 0,
        openWithDiscrepancies: 0,
        unloadingAverageMinutes: null,
        activeTotal: 23,
        nextSevenDaysTotal: 41,
      },
    };
    expect(inboundTabCount(inboundTabOf('active'), summary)).toBe(23);
    expect(inboundTabCount(inboundTabOf('next_7_days'), summary)).toBe(41);
    expect(inboundTabCount(inboundTabOf('in_transit'), summary)).toBeNull();
    expect(inboundTabCount(inboundTabOf('history'), summary)).toBeNull();
  });

  it('#748 TC7 while the summary loads or has failed, no tab has a count', () => {
    for (const state of [{ kind: 'loading' }, { kind: 'failed' }] as const) {
      for (const tab of inboundTabs) {
        expect(inboundTabCount(tab, state)).toBeNull();
      }
    }
  });
});
