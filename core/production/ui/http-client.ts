import type { z } from 'zod';
import { readCommandRefusal, readWriteSuccessData } from '@loomtiq/write/envelope';
import type { ProductionWriteResult } from './production-api';

const HTTP_NOT_FOUND = 404;

type PageQuery = Readonly<Record<string, string | number | undefined>>;

function searchOf(query: PageQuery): string {
  const given = Object.entries(query).filter(([, value]) => value !== undefined);
  return new URLSearchParams(given.map(([name, value]) => [name, String(value)])).toString();
}

/** Reads and commands over HTTP, checked against their contracts. */
export function httpClient(fetchImpl: typeof fetch) {
  const read = (path: string) => fetchImpl(path, { credentials: 'same-origin' });

  async function readPage<Page>(
    path: string,
    { query, name, schema }: { query: PageQuery; name: string; schema: z.ZodType<Page> },
  ): Promise<Page> {
    const response = await read(`${path}?${searchOf(query)}`);
    if (!response.ok) {
      throw new Error(`The ${name} could not be loaded.`);
    }
    return schema.parse(await readWriteSuccessData(response));
  }

  /** Null when the server has no record with the id of the path. */
  async function readRecord<Found>(
    path: string,
    { name, schema }: { name: string; schema: z.ZodType<Found> },
  ): Promise<Found | null> {
    const response = await read(path);
    if (response.status === HTTP_NOT_FOUND) {
      return null;
    }
    if (!response.ok) {
      throw new Error(`The ${name} could not be loaded.`);
    }
    return schema.parse(await readWriteSuccessData(response));
  }

  /**
   * Only a coded refusal is a judged answer. Any other failed answer throws, so the screen keeps the
   * command and its id for the next try.
   */
  async function post<Result>(
    path: string,
    command: unknown,
    schema: z.ZodType<Result>,
  ): Promise<ProductionWriteResult<Result>> {
    const response = await fetchImpl(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(command),
    });
    return response.ok
      ? { ok: true, result: schema.parse(await readWriteSuccessData(response)) }
      : { ok: false, failure: await readCommandRefusal(response) };
  }

  return { readPage, readRecord, post };
}
