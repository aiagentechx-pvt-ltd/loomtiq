import { describe, expect, it } from 'vitest';
import {
  canReplaceInPlace,
  initialListQuery,
  initialSortFrom,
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

describe('KIT-08 initialSortFrom', () => {
  it('KIT-08 TC1 takes the first sorted column, by its colId before its field', () => {
    expect(
      initialSortFrom([
        { field: 'code' },
        { field: 'displayName', sort: 'asc' },
        { field: 'email', sort: 'desc' },
      ]),
    ).toEqual({ field: 'displayName', direction: 'asc' });
    expect(initialSortFrom([{ colId: 'fullName', field: 'name', sort: 'desc' }])).toEqual({
      field: 'fullName',
      direction: 'desc',
    });
  });

  it('KIT-08 TC2 keeps code ascending when no column is sorted or a sorted one has no name', () => {
    expect(initialSortFrom([{ field: 'name' }])).toEqual({ field: 'code', direction: 'asc' });
    expect(initialSortFrom([{ sort: 'asc' }])).toEqual({ field: 'code', direction: 'asc' });
  });
});

describe('PERF-F11 canReplaceInPlace', () => {
  const rows = [
    { id: '1', name: 'Alpha', note: 'a' },
    { id: '2', name: 'Beta', note: 'b' },
  ];
  const base = {
    rows,
    replacement: { id: '1', name: 'Alpha', note: 'changed' },
    filtered: false,
    sortField: 'name',
  };

  it('allows a row on the page whose sorted value is unchanged', () => {
    expect(canReplaceInPlace(base)).toBe(true);
  });

  it.each([
    ['a changed sorted value', { replacement: { id: '1', name: 'Zed', note: 'a' } }],
    ['a row not on the page', { replacement: { id: '9', name: 'Alpha', note: 'a' } }],
    ['an active filter', { filtered: true }],
    ['a sorted column with no field', { sortField: undefined }],
    ['a dotted field path', { sortField: 'owner.name' }],
  ])('refuses %s', (_name, change) => {
    expect(canReplaceInPlace({ ...base, ...change })).toBe(false);
  });
});
