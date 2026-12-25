import { useEffect, useRef, useState } from 'react';
import type { RequestableItem } from '@loomtiq/contracts';

/** Active items whose code or name holds the text; the first page when the text is empty. */
export type FindItems = (search: string) => Promise<readonly RequestableItem[]>;

interface Found {
  kind: 'loading' | 'failed' | 'ready';
  items: readonly RequestableItem[];
}

/** The items of a search-as-you-type picker. A reply to an older search is ignored. */
export function useItemSearch(findItems: FindItems) {
  const [found, setFound] = useState<Found>({ kind: 'loading', items: [] });
  const newestSearch = useRef(0);

  const search = (text: string) => {
    newestSearch.current += 1;
    const thisSearch = newestSearch.current;
    const settle = (next: Found) => {
      if (thisSearch === newestSearch.current) {
        setFound(next);
      }
    };
    setFound((before) => ({ ...before, kind: 'loading' }));
    findItems(text.trim()).then(
      (items) => {
        settle({ kind: 'ready', items });
      },
      () => {
        settle({ kind: 'failed', items: [] });
      },
    );
  };

  const searchOnOpen = useRef(search);
  useEffect(() => {
    searchOnOpen.current('');
  }, []);

  return { ...found, search };
}
