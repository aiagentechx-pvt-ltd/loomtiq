import { z } from 'zod';
import { labellingPaths, reprintReasonSchema } from '@loomtiq/contracts';
import type { ReprintReasonOption } from '@loomtiq/labelling/ui';

const reasonsEnvelopeSchema = z.object({ ['data']: z.array(reprintReasonSchema) });

/** The reasons a reprint may give, as the pack lists them for the branch. */
export async function readReprintReasons(
  fetchImpl: typeof fetch = fetch,
): Promise<ReprintReasonOption[]> {
  const response = await fetchImpl(labellingPaths.reprintReasons, { credentials: 'same-origin' });
  if (!response.ok) {
    throw new Error('The reprint reasons could not be loaded.');
  }
  const envelope = reasonsEnvelopeSchema.parse(await response.json());
  return envelope['data'].map((reason) => ({ code: reason.code, label: reason.label }));
}
