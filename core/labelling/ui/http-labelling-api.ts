import { z } from 'zod';
import {
  labellingPaths,
  printJobPageSchema,
  printResultSchema,
  printerSchema,
} from '@loomtiq/contracts';
import { createScreenHttp } from '@loomtiq/ui/form';
import type { LabellingApi } from './labelling-api';

/** Browser client for the labelling routes. The shell proxies `/v1` to the api. */
export function httpLabellingApi(fetchImpl: typeof fetch = fetch): LabellingApi {
  const http = createScreenHttp(fetchImpl);

  return {
    listPrinters: () =>
      http.read(labellingPaths.printers, {
        schema: z.array(printerSchema),
        failureMessage: 'The printers could not be loaded.',
      }),
    savePrinter: (command) => http.command(labellingPaths.printers, command, printerSchema),
    listJobs({ pageToken }) {
      const query = pageToken === undefined ? '' : `?pageToken=${encodeURIComponent(pageToken)}`;
      return http.read(`${labellingPaths.jobs}${query}`, {
        schema: printJobPageSchema,
        failureMessage: 'The print log could not be loaded.',
      });
    },
    print: (command) => http.command(labellingPaths.print, command, printResultSchema),
    reprint: (command) => http.command(labellingPaths.reprint, command, printResultSchema),
    newPalletLabels: (command) =>
      http.command(labellingPaths.newPalletLabels, command, printResultSchema),
  };
}
