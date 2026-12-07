import { describe, expect, it } from 'vitest';
import { inboundBoardQuerySchema } from '@loomtiq/contracts';
import { noInboundFilters, type InboundFilterValues } from './inbound-filters';
import { boardQuery, inboundTabOf, inboundTabs, openInboundStages } from './inbound-tabs';

describe('inbound tabs', () => {
  it('PUR-T01e TC1 Active sends the open stages with no window', () => {
    const query = boardQuery('active', noInboundFilters, undefined);
    expect(query.stages).toEqual(['expected', 'unloading', 'in_review']);
    expect(query.arrivalWindow).toBeUndefined();
    expect(query.stage).toBeUndefined();
    expect(openInboundStages).toEqual(['expected', 'unloading', 'in_review']);
  });

  it('PUR-T01e TC1 Next 7 days sends the open stages and the window', () => {
    const query = boardQuery('next_7_days', noInboundFilters, undefined);
    expect(query.stages).toEqual(['expected', 'unloading', 'in_review']);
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
    for (const tab of inboundTabs) {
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
});
