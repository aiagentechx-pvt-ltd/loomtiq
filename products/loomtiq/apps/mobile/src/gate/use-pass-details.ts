import {
  dispatchPaths,
  dispatchSheetSchema,
  gatePassPaths,
  gatePassRegisterPaths,
  gatePassRegisterSchema,
  gatePassSheetSchema,
  type DispatchSheet,
  type GatePassRegisterRow,
  type GatePassSheet,
} from '@loomtiq/contracts';
import { useRead, type ReadResult } from '../lookup/use-read';
import type { GatePassRoute } from './use-pass-scan';

/** The pass as the register has it now; undefined when the register no longer holds it. */
export function usePassRow(
  { direction, number, documentId }: GatePassRoute,
  round: number,
): ReadResult<GatePassRegisterRow | undefined> {
  const path = `${gatePassRegisterPaths.register}?direction=${direction}&search=${encodeURIComponent(number)}`;
  const found = useRead(path, round, gatePassRegisterSchema);
  return found.kind === 'ready'
    ? { kind: 'ready', value: found.value.rows.find((row) => row.document.id === documentId) }
    : found;
}

/** What the vehicle carries: the expected receipt of an inbound pass, the dispatch of an outbound one. */
export type PassSheet =
  { direction: 'inbound'; sheet: GatePassSheet } | { direction: 'outbound'; sheet: DispatchSheet };

export function usePassSheet(
  { direction, documentId }: GatePassRoute,
  round: number,
): ReadResult<PassSheet> {
  const isInbound = direction === 'inbound';
  const inbound = useRead(
    isInbound ? gatePassPaths.sheet.replace('{expectedReceiptId}', documentId) : undefined,
    round,
    gatePassSheetSchema,
  );
  const outbound = useRead(
    isInbound ? undefined : dispatchPaths.sheet.replace('{dispatchId}', documentId),
    round,
    dispatchSheetSchema,
  );
  if (isInbound) {
    return inbound.kind === 'ready'
      ? { kind: 'ready', value: { direction, sheet: inbound.value } }
      : inbound;
  }
  return outbound.kind === 'ready'
    ? { kind: 'ready', value: { direction, sheet: outbound.value } }
    : outbound;
}
