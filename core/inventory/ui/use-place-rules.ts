import { useCallback, useEffect, useRef, useState } from 'react';
import type { PlaceRuleList } from '@loomtiq/contracts';
import type { PlaceRuleApi } from './http-place-rule-api';

type PlaceRulesState =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; value: PlaceRuleList };

/** The place rules of the caller's branches, read again whenever `reload` is called. */
export function usePlaceRules(api: PlaceRuleApi) {
  const [state, setState] = useState<PlaceRulesState>({ kind: 'loading' });
  const [readCount, setReadCount] = useState(0);
  const latestRead = useRef(0);

  const reload = useCallback(() => {
    latestRead.current += 1;
    const read = latestRead.current;
    setReadCount(read);
    setState({ kind: 'loading' });
    api.list().then(
      (value) => {
        if (read === latestRead.current) {
          setState({ kind: 'ready', value });
        }
      },
      () => {
        if (read === latestRead.current) {
          setState({ kind: 'failed' });
        }
      },
    );
  }, [api]);

  useEffect(reload, [reload]);
  return { state, readCount, reload };
}
