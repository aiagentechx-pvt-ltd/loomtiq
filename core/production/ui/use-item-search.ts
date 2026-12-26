import { useEffect, useRef, useState } from 'react';
import type { RequestableItem } from '@loomtiq/contracts';

/** Active items whose code or name holds the text; the first page when the text is empty. */
export type FindItems = (search: string) => Promise<readonly RequestableItem[]>;

/** A search that asks once for each text, for a form with a picker in every row. A failed one is asked again. */
export function rememberedSearch(findItems: FindItems): FindItems {
  const answers = new Map<string, ReturnType<FindItems>>();
  return (search) => {
    const known = answers.get(search);
    if (known !== undefined) {
      return known;
    }
    const answer = findItems(search);
    answers.set(search, answer);
    answer.catch(() => {
      answers.delete(search);
    });
    return answer;
  };
}

interface ItemSearch {
  kind: 'loading' | 'failed' | 'ready';
  items: readonly RequestableItem[];
  /** The text the last search was for. */
  searched: string;
}

/** The items of a search-as-you-type picker. A reply to an older search is ignored. */
export function useItemSearch(findItems: FindItems) {
  const [state, setState] = useState<ItemSearch>({ kind: 'loading', items: [], searched: '' });
  const newestSearch = useRef(0);

  const search = (typed: string) => {
    const searched = typed.trim();
    newestSearch.current += 1;
    const thisSearch = newestSearch.current;
    const settle = (kind: 'failed' | 'ready', items: readonly RequestableItem[]) => {
      if (thisSearch === newestSearch.current) {
        setState({ kind, items, searched });
      }
    };
    setState(({ items }) => ({ kind: 'loading', items, searched }));
    findItems(searched).then(
      (items) => {
        settle('ready', items);
      },
      () => {
        settle('failed', []);
      },
    );
  };

  // `search` is new on every render, so as a dependency of the effect it would search without end.
  const firstSearch = useRef(search);
  useEffect(() => {
    firstSearch.current('');
  }, []);

  return { ...state, search };
}
