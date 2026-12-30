import { useEffect, useRef, useState } from 'react';
import {
  dispatchPassCode,
  dispatchPaths,
  dispatchLookupSchema,
  gatePassCode,
  gatePassPaths,
  gatePassRegisterPaths,
  gatePassRegisterSchema,
  gatePassSheetSchema,
  type GatePassRegisterRow,
} from '@loomtiq/contracts';
import {
  FieldApiError,
  FieldApiErrorKind,
  type FieldApi,
  type Reachability,
} from '@loomtiq/mobile-kit';
import { scanAccepted, scanRefused } from '@loomtiq/mobile-ui';
import { useFieldApi } from '../api/field-api-context';
import { wordsNotice, type Notice } from '../commands/send-failure';
import type { AppRoute } from '../navigation/routes';
import { gateFailureKey } from './gate-failure';
import { isSameText } from './pass-words';

export type GatePassRoute = Extract<AppRoute, { name: 'gatePass' }>;

export const passRoute = ({
  direction,
  number,
  document,
}: Pick<GatePassRegisterRow, 'direction' | 'number' | 'document'>): GatePassRoute => ({
  name: 'gatePass',
  direction,
  number,
  documentId: document.id,
});

const codeQuery = (path: string, code: string) => `${path}?code=${encodeURIComponent(code)}`;

async function inboundPassOf(api: FieldApi, code: string): Promise<GatePassRoute[]> {
  const sheet = await api.read(codeQuery(gatePassPaths.lookup, code), gatePassSheetSchema);
  if (sheet.gatePass === null) return [];
  const { expectedReceipt, gatePass } = sheet;
  return [passRoute({ direction: 'inbound', number: gatePass.number, document: expectedReceipt })];
}

async function outboundPassOf(api: FieldApi, code: string): Promise<GatePassRoute[]> {
  const { dispatch } = await api.read(codeQuery(dispatchPaths.lookup, code), dispatchLookupSchema);
  if (dispatch === null) return [];
  const document = { id: dispatch.dispatchId, number: dispatch.number };
  return [passRoute({ direction: 'outbound', number: dispatch.passNumber, document })];
}

/** The passes still open whose number or vehicle is exactly the text; of one that left, only its number. */
async function passesNamed(api: FieldApi, text: string): Promise<GatePassRoute[]> {
  const path = `${gatePassRegisterPaths.register}?search=${encodeURIComponent(text)}`;
  const { rows } = await api.read(path, gatePassRegisterSchema);
  const isOpen = ({ state }: GatePassRegisterRow) => state === 'issued' || state === 'on_site';
  return rows
    .filter(
      (row) => isSameText(row.number, text) || (isOpen(row) && isSameText(row.vehicleRef, text)),
    )
    .map(passRoute);
}

/** The passes a scan names: the QR of either pass, or a typed pass number or vehicle number. */
async function passesOf(api: FieldApi, scanned: string): Promise<GatePassRoute[]> {
  const inbound = gatePassCode.safeParse(scanned);
  const outbound = dispatchPassCode.safeParse(scanned);
  try {
    if (inbound.success) return await inboundPassOf(api, inbound.data);
    if (outbound.success) return await outboundPassOf(api, outbound.data);
    return await passesNamed(api, scanned);
  } catch (error) {
    if (error instanceof FieldApiError && error.kind === FieldApiErrorKind.notFound) return [];
    throw error;
  }
}

/** What the last scan came to when it did not open a pass. */
export type PassScanOutcome =
  { kind: 'notice'; notice: Notice } | { kind: 'several'; routes: readonly GatePassRoute[] };

/** Opens the pass a scan names. A newer scan, or leaving the screen, drops an older answer. */
export function usePassScan(connection: Reachability, open: (route: AppRoute) => void) {
  const api = useFieldApi();
  const [lastCode, setLastCode] = useState<string>();
  const [outcome, setOutcome] = useState<PassScanOutcome>();
  const latest = useRef(0);
  useEffect(
    () => () => {
      latest.current += 1;
    },
    [],
  );

  const refuse = (notice: Notice) => {
    scanRefused();
    setOutcome({ kind: 'notice', notice });
  };

  const settle = (scanned: string, routes: readonly GatePassRoute[]) => {
    const [first, ...others] = routes;
    if (first === undefined) {
      refuse(wordsNotice('floor.gate.list.noMatch', { code: scanned }));
      return;
    }
    scanAccepted();
    if (others.length === 0) open(first);
    else setOutcome({ kind: 'several', routes });
  };

  const handleScan = async (scanned: string) => {
    latest.current += 1;
    const mine = latest.current;
    setLastCode(scanned);
    setOutcome(undefined);
    if (connection === 'offline') {
      refuse(wordsNotice('floor.off.needsNetwork'));
      return;
    }
    try {
      const routes = await passesOf(api, scanned);
      if (mine === latest.current) settle(scanned, routes);
    } catch (error) {
      if (mine === latest.current)
        refuse(
          wordsNotice(
            gateFailureKey(error, {
              forbidden: 'floor.gate.list.scanForbidden',
              failed: 'floor.home.scanFailed',
            }),
          ),
        );
    }
  };

  return {
    lastCode,
    outcome,
    handleScan,
    noticeCameraRefused: () =>
      setOutcome({ kind: 'notice', notice: wordsNotice('floor.dock.device.cameraRefused') }),
  };
}
