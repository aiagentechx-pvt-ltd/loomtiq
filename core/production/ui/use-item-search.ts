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

interface SearchState<Found> {
  kind: 'loading' | 'failed' | 'ready';
  found: readonly Found[];
  /** The text the last search was for. */
  searched: string;
}

/** What a search-as-you-type picker found. A reply to an older search is ignored. */
export function useTypedSearch<Found>(find: (search: string) => Promise<readonly Found[]>) {
  const [state, setState] = useState<SearchState<Found>>({
    kind: 'loading',
    found: [],
    searched: '',
  });
  const newestSearch = useRef(0);

  const search = (typed: string) => {
    const searched = typed.trim();
    newestSearch.current += 1;
    const thisSearch = newestSearch.current;
    const settle = (kind: 'failed' | 'ready', found: readonly Found[]) => {
      if (thisSearch === newestSearch.current) {
        setState({ kind, found, searched });
      }
    };
    setState(({ found }) => ({ kind: 'loading', found, searched }));
    find(searched).then(
      (found) => {
        settle('ready', found);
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
