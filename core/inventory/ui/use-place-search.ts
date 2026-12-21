import { useEffect, useRef, useState } from 'react';
import type { SelectOption } from '@loomtiq/ui/form';

/** One page of places. `search` and `pageToken` are undefined for the first, unfiltered page. */
export type PlaceFinder = (
  search: string | undefined,
  pageToken: string | undefined,
) => Promise<{ rows: SelectOption<string>[]; nextPageToken: string | null }>;

interface LoadedPage {
  /** The search these rows were loaded for. */
  search: string | undefined;
  rows: readonly SelectOption<string>[];
  nextPageToken: string | null;
}

/**
 * The options of a search-as-you-type place picker. It loads the first page on mount, keeps the
 * chosen place in `options` whatever the search returns, and ignores a reply to an older request.
 */
export function usePlaceSearch(find: PlaceFinder, chosen: string | undefined) {
  const [page, setPage] = useState<LoadedPage>(emptyPage);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const latestRequest = useRef(0);
  const seen = useRef(new Map<string, SelectOption<string>>());
  const findRef = useRef(find);
  findRef.current = find;

  function load(search: string | undefined, pageToken: string | undefined) {
    latestRequest.current += 1;
    const request = latestRequest.current;
    setLoading(true);
    findRef.current(search, pageToken).then(
      (reply) => {
        if (request !== latestRequest.current) {
          return;
        }
        reply.rows.forEach((row) => seen.current.set(row.value, row));
        setPage((before) => ({
          search,
          rows: pageToken === undefined ? reply.rows : mergeRows(before.rows, reply.rows),
          nextPageToken: reply.nextPageToken,
        }));
        setFailed(false);
        setLoading(false);
      },
      () => {
        if (request === latestRequest.current) {
          if (pageToken === undefined) {
            setPage(emptyPage);
          }
          setFailed(true);
          setLoading(false);
        }
      },
    );
  }

  useEffect(() => {
    load(undefined, undefined);
  }, []);

  const chosenOption = chosen === undefined ? undefined : seen.current.get(chosen);
  const isListed = page.rows.some((row) => row.value === chosen);
  return {
    options: chosenOption && !isListed ? [chosenOption, ...page.rows] : page.rows,
    loading,
    failed,
    hasMore: page.nextPageToken !== null,
    search(text: string) {
      load(text.trim() === '' ? undefined : text.trim(), undefined);
    },
    loadMore() {
      if (page.nextPageToken === null || loading) {
        return;
      }
      load(page.search, page.nextPageToken);
    },
  };
}

const emptyPage: LoadedPage = { search: undefined, rows: [], nextPageToken: null };

function mergeRows(
  before: readonly SelectOption<string>[],
  added: readonly SelectOption<string>[],
): SelectOption<string>[] {
  const known = new Set(before.map((row) => row.value));
  return [...before, ...added.filter((row) => !known.has(row.value))];
}
