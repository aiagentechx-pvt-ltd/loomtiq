import {
  gatePassRegisterQuerySchema,
  type GatePassRegister,
  type GatePassRegisterQuery,
  type GatePassRegisterRow,
} from '@loomtiq/contracts';
import { memoryPage } from '@loomtiq/ui/form';
import { gateSampleIds } from './gate-sample';

function samplePassId(index: number): string {
  return `0199b2a0-7c31-7abc-8def-34${String(index).padStart(10, '0')}`;
}

function sampleDocumentId(index: number): string {
  return `0199b2a0-7c31-7abc-8def-35${String(index).padStart(10, '0')}`;
}

/** One pass in each state, newest issued first: two inbound and two outbound. */
export const gateSamplePasses: readonly GatePassRegisterRow[] = [
  {
    gatePassId: samplePassId(1),
    number: 'GP-00014',
    direction: 'inbound',
    state: 'on_site',
    vehicleRef: 'TRK-4471',
    driverName: 'Rahul K',
    sealRef: 'SL-88120',
    partyName: 'First Supplier',
    document: { id: gateSampleIds.expectedReceipt, number: 'ER-7701' },
    paperRef: 'PL-77131',
    issuedAt: '2026-12-01T06:00:00.000Z',
    gateInAt: '2026-12-01T07:00:00.000Z',
    gateOutAt: null,
  },
  {
    gatePassId: samplePassId(2),
    number: 'GPO-00009',
    direction: 'outbound',
    state: 'issued',
    vehicleRef: 'TRK-7781',
    driverName: 'Imran S',
    sealRef: null,
    partyName: 'First Customer',
    document: { id: sampleDocumentId(1), number: 'DN-00009' },
    paperRef: 'DN-00009',
    issuedAt: '2026-12-01T05:30:00.000Z',
    gateInAt: null,
    gateOutAt: null,
  },
  {
    gatePassId: samplePassId(3),
    number: 'GPO-00008',
    direction: 'outbound',
    state: 'left',
    vehicleRef: 'TRK-6610',
    driverName: 'Sunil P',
    sealRef: 'SL-88119',
    partyName: 'Second Customer',
    document: { id: sampleDocumentId(2), number: 'DN-00008' },
    paperRef: 'DN-00008',
    issuedAt: '2026-11-30T09:00:00.000Z',
    gateInAt: null,
    gateOutAt: '2026-11-30T10:15:00.000Z',
  },
  {
    gatePassId: samplePassId(4),
    number: 'GP-00013',
    direction: 'inbound',
    state: 'cancelled',
    vehicleRef: 'TRK-0410',
    driverName: 'Arif H',
    sealRef: null,
    partyName: 'Second Supplier',
    document: { id: gateSampleIds.expectedReceiptOther, number: 'ER-7702' },
    paperRef: null,
    issuedAt: '2026-11-30T08:00:00.000Z',
    gateInAt: null,
    gateOutAt: null,
  },
];

function matchesSearch(row: GatePassRegisterRow, search: string): boolean {
  const wanted = search.toLowerCase();
  return [row.number, row.vehicleRef, row.document.number, row.paperRef].some((text) =>
    text?.toLowerCase().includes(wanted),
  );
}

/** The register read of the in-memory gate, over passes given newest first. */
export function memoryPassRegister(passes: readonly GatePassRegisterRow[] = gateSamplePasses) {
  return (query: GatePassRegisterQuery = {}): Promise<GatePassRegister> => {
    const { direction, state, search, pageSize, pageToken } =
      gatePassRegisterQuerySchema.parse(query);
    const found = passes.filter(
      (row) =>
        (direction === undefined || row.direction === direction) &&
        (state === undefined || row.state === state) &&
        (search === undefined || matchesSearch(row, search)),
    );
    return Promise.resolve(memoryPage(found, pageToken, pageSize));
  };
}
