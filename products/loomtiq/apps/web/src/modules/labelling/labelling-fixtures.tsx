import { render, type RenderResult } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { Printer } from '@loomtiq/contracts';
import { UiKitProvider } from '@loomtiq/ui/shell';
import type { LabellingApi } from '@loomtiq/labelling/ui';

export const PRINTER_ON_ID = '0191a0a0-0000-7000-8000-0000000000a1';
const PRINTER_OFF_ID = '0191a0a0-0000-7000-8000-0000000000a2';
export const SUBJECT_ID = '0191a0a0-0000-7000-8000-0000000000c1';

const printerOn: Printer = {
  id: PRINTER_ON_ID,
  name: 'Goods-in 1',
  host: '192.168.1.20',
  dpi: 203,
  widthMm: 100,
  heightMm: 150,
  active: true,
  version: 1,
};

export const printers: Printer[] = [
  printerOn,
  {
    id: PRINTER_OFF_ID,
    name: 'Dispatch desk',
    host: '192.168.1.21',
    dpi: 300,
    widthMm: 100,
    heightMm: 60,
    active: false,
    version: 2,
  },
];

export const printerGrants = [{ module: 'labelling', menu: 'printer', actions: ['view', 'save'] }];

/** An api whose every call is a fresh spy; override the calls a spec cares about. */
export function makeApi(overrides: Partial<LabellingApi> = {}): LabellingApi {
  return {
    listPrinters: vi.fn<LabellingApi['listPrinters']>().mockResolvedValue(printers),
    savePrinter: vi.fn<LabellingApi['savePrinter']>().mockResolvedValue({
      ok: true,
      result: { ...printerOn, version: 2 },
    }),
    listJobs: vi
      .fn<LabellingApi['listJobs']>()
      .mockResolvedValue({ rows: [], nextPageToken: null }),
    print: vi.fn<LabellingApi['print']>().mockResolvedValue({
      ok: true,
      result: { commandId: 'c', jobId: 'j', outcome: 'sent', labelCount: 1, codes: [] },
    }),
    reprint: vi.fn<LabellingApi['reprint']>().mockResolvedValue({
      ok: true,
      result: { commandId: 'c', jobId: 'j', outcome: 'sent', labelCount: 1, codes: [] },
    }),
    newPalletLabels: vi.fn<LabellingApi['newPalletLabels']>(),
    ...overrides,
  };
}

export function renderInKit(node: ReactNode): RenderResult {
  return render(<UiKitProvider timeZone="UTC">{node}</UiKitProvider>);
}
