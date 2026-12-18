import { useEffect, useRef, useState } from 'react';
import { LIST_SEARCH_DEBOUNCE_MS } from '../patterns/search-debounce';
import { useMessages } from '../provider/use-ui';

export interface ServerSearchProps {
  /** The chosen value; with none, the select is given null so it never keeps the Load more row. */
  value?: string;
  options: readonly { value: string; label: string }[];
  onSearch?: (text: string) => void;
  hasMore?: boolean;
  onLoadMore?: () => void;
}

/** A value no option has; the "Load more" row carries it so the list can be walked by keyboard. */
const LOAD_MORE_VALUE = '\u0000load-more';

/**
 * The antd props that turn a select into a server-search picker; nothing when `onSearch` is absent.
 * "Load more" is the last option: choosing it calls `onLoadMore`, keeps the list open and the
 * typed text, and never becomes the value.
 */
export function useServerSearch({
  value,
  options,
  onSearch,
  hasMore,
  onLoadMore,
}: ServerSearchProps) {
  const t = useMessages();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const loadingMore = useRef(false);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  useEffect(() => () => clearTimeout(timer.current), []);
  if (!onSearch) return undefined;
  return {
    props: {
      value: value ?? null,
      options: hasMore
        ? [
            ...options,
            {
              value: LOAD_MORE_VALUE,
              label: t('list.loadMore'),
              style: { color: 'var(--lq-primary)' },
            },
          ]
        : [...options],
      open,
      onOpenChange: (next: boolean) => {
        if (loadingMore.current) {
          loadingMore.current = false;
          return;
        }
        setOpen(next);
      },
      showSearch: {
        filterOption: false,
        searchValue: text,
        onSearch: (next: string) => {
          if (loadingMore.current) return;
          setText(next);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => onSearch(next), LIST_SEARCH_DEBOUNCE_MS);
        },
      },
    },
    /** True when `chosen` was the "Load more" row, which the caller must not treat as a value. */
    takeLoadMore: (chosen: string) => {
      if (chosen !== LOAD_MORE_VALUE) return false;
      loadingMore.current = true;
      onLoadMore?.();
      return true;
    },
  };
}
