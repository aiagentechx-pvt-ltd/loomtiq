import { describe, expect, it } from 'vitest';
import {
  initialListQuery,
  LIST_SEARCH_DEBOUNCE_MS,
  listBody,
  listQueryReducer,
  sameFilters,
  sortFromModel,
  textFilters,
} from './list-query';

describe('list query', () => {
  it('starts at page 1, 25 rows, code ascending', () => {
    expect(initialListQuery()).toMatchObject({
      status: 'active',
      page: 1,
      pageSize: 25,
      sortField: 'code',
      sortDirection: 'asc',
      columnFilters: {},
    });
  });

  it('resets the page when search, status, sort, or filters change', () => {
    const start = { ...initialListQuery(), page: 3 };
    expect(listQueryReducer(start, { type: 'search', search: 'har' }).page).toBe(1);
    expect(listQueryReducer(start, { type: 'status', status: 'inactive' }).page).toBe(1);
    expect(listQueryReducer(start, { type: 'sort', field: 'title', direction: 'desc' }).page).toBe(
      1,
    );
    expect(listQueryReducer(start, { type: 'filters', columnFilters: { code: 'N' } }).page).toBe(1);
    expect(listQueryReducer(start, { type: 'page', page: 3 })).not.toBe(start);
  });

  it('keeps the same state when the search does not change', () => {
    const start = initialListQuery();
    expect(listQueryReducer(start, { type: 'search', search: '' })).toBe(start);
  });

  it('waits 300 ms before a search is sent', () => {
    expect(LIST_SEARCH_DEBOUNCE_MS).toBe(300);
  });

  it('rejects a page size outside 25, 50, and 100', () => {
    const start = initialListQuery();
    expect(listQueryReducer(start, { type: 'pageSize', pageSize: 10 as never })).toBe(start);
    expect(listQueryReducer(start, { type: 'pageSize', pageSize: 50 }).pageSize).toBe(50);
  });

  it('chooses the body from the first load, the tab, and the filters', () => {
    expect(
      listBody({
        loading: true,
        loaded: false,
        error: false,
        total: 0,
        filtered: false,
        status: 'active',
      }),
    ).toBe('loading');
    expect(
      listBody({
        loading: false,
        loaded: true,
        error: true,
        total: 0,
        filtered: false,
        status: 'active',
      }),
    ).toBe('error');
    expect(
      listBody({
        loading: false,
        loaded: true,
        error: false,
        total: 0,
        filtered: false,
        status: 'active',
      }),
    ).toBe('empty-first');
    expect(
      listBody({
        loading: false,
        loaded: true,
        error: false,
        total: 0,
        filtered: false,
        status: 'inactive',
      }),
    ).toBe('empty-inactive');
    expect(
      listBody({
        loading: false,
        loaded: true,
        error: false,
        total: 0,
        filtered: true,
        status: 'active',
      }),
    ).toBe('empty-filtered');
    expect(
      listBody({
        loading: true,
        loaded: true,
        error: false,
        total: 2,
        filtered: false,
        status: 'active',
      }),
    ).toBe('rows');
  });

  it('reads text contains filters and sort models', () => {
    expect(
      textFilters({ code: { filter: ' ab ' }, title: { filter: '' }, updatedAt: { filter: 1 } }),
    ).toEqual({
      code: 'ab',
    });
    expect(textFilters(null)).toEqual({});
    expect(sameFilters({ code: 'a' }, { code: 'a' })).toBe(true);
    expect(sameFilters({ code: 'a' }, { code: 'b' })).toBe(false);
    expect(
      sortFromModel([{ colId: 'title', sort: 'desc' }], { field: 'code', direction: 'asc' }),
    ).toEqual({
      field: 'title',
      direction: 'desc',
    });
    expect(sortFromModel([], { field: 'code', direction: 'asc' })).toEqual({
      field: 'code',
      direction: 'asc',
    });
  });
});
