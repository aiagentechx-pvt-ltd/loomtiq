import { useEffect, useState } from 'react';
import type { FieldApi } from '@loomtiq/mobile-kit';
import type { z } from 'zod';
import { useFieldApi } from '../api/field-api-context';

export type ReadResult<T> =
  { kind: 'loading' } | { kind: 'ready'; value: T } | { kind: 'failed'; error: unknown };

/** An answer is kept with the round and path it was asked for, so one for any other is never drawn. */
interface Answer<T> {
  asked: string;
  result: ReadResult<T>;
}

const LOADING = { kind: 'loading' } as const;

interface ReadOptions<T> {
  path: string | undefined;
  round: number;
  schema: z.ZodType<T>;
  /** Which read of the field API answers it. */
  by: Extract<keyof FieldApi, 'read' | 'readPlain'>;
}

/**
 * One read for one scan round. A newer round or path shows loading in the very render that
 * changes it, and an older reply that arrives late is dropped.
 */
function useReadBy<T>({ path, round, schema, by }: ReadOptions<T>): ReadResult<T> {
  const api = useFieldApi();
  const [answer, setAnswer] = useState<Answer<T>>();
  const asked = `${round} ${path}`;
  useEffect(() => {
    if (path === undefined) return undefined;
    let current = true;
    const keep = (result: ReadResult<T>) => {
      if (current) setAnswer({ asked, result });
    };
    api[by](path, schema).then(
      (value) => keep({ kind: 'ready', value }),
      (error: unknown) => keep({ kind: 'failed', error }),
    );
    return () => {
      current = false;
    };
  }, [api, by, path, asked, schema]);
  return answer?.asked === asked ? answer.result : LOADING;
}

export function useRead<T>(
  path: string | undefined,
  round: number,
  schema: z.ZodType<T>,
): ReadResult<T> {
  return useReadBy({ path, round, schema, by: 'read' });
}

/** As `useRead`, for an answer without `{ data }`. */
export function usePlainRead<T>(path: string, round: number, schema: z.ZodType<T>): ReadResult<T> {
  return useReadBy({ path, round, schema, by: 'readPlain' });
}
