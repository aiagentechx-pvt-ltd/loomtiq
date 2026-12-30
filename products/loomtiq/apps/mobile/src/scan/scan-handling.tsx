import { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { gatePassCode, inventoryReadPaths, scanResultSchema } from '@loomtiq/contracts';
import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import {
  FieldApiError,
  FieldApiErrorKind,
  type FieldApi,
  type Reachability,
} from '@loomtiq/mobile-kit';
import { BarcodeCamera } from '@loomtiq/mobile-kit/device';
import {
  FieldCard,
  MessageText,
  PickRow,
  ScanDock,
  scanAccepted,
  scanRefused,
} from '@loomtiq/mobile-ui';
import { useFieldApi } from '../api/field-api-context';
import type { AppRoute } from '../navigation/routes';
import { useSessionActivity } from '../sign-in/session-activity';
import { routeForGatePass } from './delivery-scan';
import { routeForScan, type ScanMatch, type ScanOutcome } from './scan-route';

export type ScanNotice =
  | { kind: 'nothing'; code: string }
  | { kind: 'several'; code: string; matches: readonly ScanMatch[] }
  | Extract<ScanOutcome, { kind: 'stands' }>
  | { kind: 'unavailable' }
  | { kind: 'forbidden' }
  | { kind: 'deliveryForbidden' }
  | { kind: 'failed' }
  | { kind: 'stockFailed' }
  | { kind: 'cameraRefused' };

/** Why a scan call failed, in the person's words: no network, no right to look up stock, or anything else. */
export function noticeForFailure(error: unknown): ScanNotice {
  if (!(error instanceof FieldApiError)) return { kind: 'failed' };
  if (error.kind === FieldApiErrorKind.unreachable) return { kind: 'unavailable' };
  if (error.kind === FieldApiErrorKind.forbidden) return { kind: 'forbidden' };
  return { kind: 'failed' };
}

/** The gate pass of a delivery leads to its receiving; any other code is looked up in the stock. */
async function outcomeOf(api: FieldApi, code: string): Promise<ScanOutcome> {
  const pass = gatePassCode.safeParse(code);
  if (pass.success) return routeForGatePass(api, pass.data);
  const path = `${inventoryReadPaths.scan}?scanned=${encodeURIComponent(code)}`;
  return routeForScan(await api.read(path, scanResultSchema));
}

/** As `noticeForFailure`, naming the right that is missing for the code that was scanned. */
function noticeForScanFailure(error: unknown, code: string): ScanNotice {
  const notice = noticeForFailure(error);
  const isPass = gatePassCode.safeParse(code).success;
  return isPass && notice.kind === 'forbidden' ? { kind: 'deliveryForbidden' } : notice;
}

/** The scan route, then the vibration, then the screen or the refusal. A newer scan or leaving the screen drops an older answer. */
export function useScanHandling(connection: Reachability, openRoute: (route: AppRoute) => void) {
  const api = useFieldApi();
  const [notice, setNotice] = useState<ScanNotice>();
  const [lastCode, setLastCode] = useState<string>();
  const latest = useRef(0);
  useEffect(
    () => () => {
      latest.current += 1;
    },
    [],
  );

  const refuse = (next: ScanNotice) => {
    scanRefused();
    setNotice(next);
  };

  const handleScan = async (code: string) => {
    latest.current += 1;
    const mine = latest.current;
    setLastCode(code);
    setNotice(undefined);
    if (connection === 'offline') {
      refuse({ kind: 'unavailable' });
      return;
    }
    try {
      const outcome = await outcomeOf(api, code);
      if (mine !== latest.current) return;
      if (outcome.kind === 'none') {
        refuse({ kind: 'nothing', code });
        return;
      }
      if (outcome.kind === 'stands') {
        refuse(outcome);
        return;
      }
      if (outcome.kind === 'open') {
        scanAccepted();
        openRoute(outcome.route);
        return;
      }
      scanAccepted();
      setNotice({ kind: 'several', code, matches: outcome.matches });
    } catch (error) {
      if (mine === latest.current) refuse(noticeForScanFailure(error, code));
    }
  };

  const pickMatch = (route: AppRoute) => {
    setNotice(undefined);
    openRoute(route);
  };

  /** For a step that takes over the screen: no notice stays, and the answer to a scan still on its way is dropped. */
  const dropScan = () => {
    latest.current += 1;
    setNotice(undefined);
  };

  return { notice, lastCode, setNotice, handleScan, pickMatch, dropScan };
}

function noticeWords(notice: ScanNotice): { key: MessageKey; values?: MessageValues } {
  switch (notice.kind) {
    case 'nothing':
      return { key: 'floor.home.noMatch', values: { code: notice.code } };
    case 'several':
      return { key: 'floor.home.severalMatches', values: { code: notice.code } };
    case 'unavailable':
      return { key: 'floor.off.needsNetwork' };
    case 'forbidden':
      return { key: 'floor.home.scanForbidden' };
    case 'stands':
      return { key: notice.messageKey, values: { number: notice.number } };
    case 'deliveryForbidden':
      return { key: 'floor.receive.forbidden' };
    case 'failed':
      return { key: 'floor.home.scanFailed' };
    case 'stockFailed':
      return { key: 'floor.lookup.stockFailed' };
    case 'cameraRefused':
      return { key: 'floor.dock.device.cameraRefused' };
  }
}

/** What the last scan found when it did not open a screen; several matches are listed to pick from. */
export function ScanNoticeCard({
  notice,
  onPick,
}: {
  notice: ScanNotice;
  onPick: (route: AppRoute) => void;
}) {
  const { key, values } = noticeWords(notice);
  return (
    <FieldCard tone={notice.kind === 'several' ? 'warning' : 'error'}>
      <MessageText messageKey={key} values={values} />
      {notice.kind === 'several' &&
        notice.matches.map((match) => (
          <PickRow
            key={`${match.code}-${JSON.stringify(match.route)}`}
            text={match.code}
            onPress={() => onPick(match.route)}
          />
        ))}
    </FieldCard>
  );
}

/** The scan dock of the field screens: scanner, typed code and the camera. */
export function FieldScanDock({
  onScan,
  lastCode,
  placeholderKey,
  onCameraRefused,
  cameraLent = false,
  focusLent,
}: {
  onScan: (code: string) => void;
  lastCode: string | undefined;
  placeholderKey: MessageKey;
  onCameraRefused: () => void;
  /** True while the screen itself uses the camera: a handheld gives it to one view at a time. */
  cameraLent?: boolean;
  /** True while the screen's own text field is open. */
  focusLent?: boolean;
}) {
  const noteActivity = useSessionActivity();
  const takeCode = (code: string) => {
    if (noteActivity()) {
      onScan(code);
    }
  };
  return (
    <ScanDock
      onScan={takeCode}
      lastCode={lastCode}
      placeholderKey={placeholderKey}
      focusLent={focusLent}
      camera={(onCode) =>
        cameraLent ? null : (
          <BarcodeCamera
            onCode={onCode}
            onRefused={onCameraRefused}
            style={StyleSheet.absoluteFill}
          />
        )
      }
      rfidOffReasonKey="floor.off.noHardware"
    />
  );
}
