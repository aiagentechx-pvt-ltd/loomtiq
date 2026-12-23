import type { z } from 'zod';
import { readCommandRefusal, readWriteSuccessData } from '@loomtiq/write/envelope';

/** Posts a command the screen holds until it is judged: throws when the answer does not judge it. */
export async function postHeldCommand<Result>(
  send: (path: string, init: RequestInit) => Promise<Response>,
  path: string,
  { command, resultSchema }: { command: unknown; resultSchema: z.ZodType<Result> },
) {
  const response = await send(path, { method: 'POST', body: JSON.stringify(command) });
  if (!response.ok) {
    return { ok: false, failure: await readCommandRefusal(response) } as const;
  }
  const result = resultSchema.parse(await readWriteSuccessData(response));
  return { ok: true, result } as const;
}
