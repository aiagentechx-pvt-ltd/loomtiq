import { useEffect, useRef, useState } from 'react';
import { StyleSheet } from 'react-native';
import { inventoryReadPaths, scanResultSchema, workingContextSchema } from '@loomtiq/contracts';
import type { MessageKey, MessageValues } from '@loomtiq/i18n';
import { FieldApiError, FieldApiErrorKind, type Reachability } from '@loomtiq/mobile-kit';
import { BarcodeCamera } from '@loomtiq/mobile-kit/device';
import {
  ButtonRow,
  FieldButton,
  FieldCard,
  FloorFrame,
  LabelValueGrid,
  MenuSheet,
  MessageText,
  PickRow,
  ScanDock,
  scanAccepted,
  scanRefused,
  StatusTag,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import { useFieldApi } from '../api/field-api-context';
import { isBuilt, type AppRoute, type ScreenProps } from '../navigation/routes';
import { routeForScan, type ScanMatch } from '../scan/scan-route';

/** The auth routes are the only ones served without the `/v1` prefix. */
const AUTH_CONTEXT_PATH = '/auth/context';
const MINUTE_MS = 60_000;
/** Shown for a queue count while no inbox gives one. */
const NO_COUNT = '—';

/** The time of day on this device, 24-hour, for the status strip. */
function useMinuteClock(): string {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let ticker: ReturnType<typeof setInterval> | undefined;
    // The first tick waits for the next minute boundary, so the strip changes with the clock on the wall.
    const alignment = setTimeout(
      () => {
        setNow(new Date());
        ticker = setInterval(() => setNow(new Date()), MINUTE_MS);
      },
      MINUTE_MS - (Date.now() % MINUTE_MS),
    );
    return () => {
      clearTimeout(alignment);
      clearInterval(ticker);
    };
  }, []);
  return now.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
}

/** The employee's name from the working context; until it arrives, or if it cannot, the employee code. */
function useEmployeeName(employeeCode: string): string {
  const api = useFieldApi();
  const [name, setName] = useState<string>();
  useEffect(() => {
    let current = true;
    api.read(AUTH_CONTEXT_PATH, workingContextSchema).then(
      (context) => {
        if (current) setName(context.employee.name);
      },
      // The connection strip already reports a failed call; the code is the greeting's fallback.
      () => {
        if (current) setName(undefined);
      },
    );
    return () => {
      current = false;
    };
  }, [api]);
  return name ?? employeeCode;
}

type ScanNotice =
  | { kind: 'nothing'; code: string }
  | { kind: 'several'; code: string; matches: readonly ScanMatch[] }
  | { kind: 'unavailable' }
  | { kind: 'forbidden' }
  | { kind: 'failed' }
  | { kind: 'notBuilt' }
  | { kind: 'cameraRefused' };

/** Why a scan call failed, in the person's words: no network, no right to look up stock, or anything else. */
function noticeForFailure(error: unknown): ScanNotice {
  if (!(error instanceof FieldApiError)) return { kind: 'failed' };
  if (error.kind === FieldApiErrorKind.unreachable) return { kind: 'unavailable' };
  if (error.kind === FieldApiErrorKind.forbidden) return { kind: 'forbidden' };
  return { kind: 'failed' };
}

/** The scan route, then the vibration, then the screen or the refusal. A newer scan or leaving home drops an older answer. */
function useScanHandling(connection: Reachability, openRoute: (route: AppRoute) => void) {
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
      const path = `${inventoryReadPaths.scan}?scanned=${encodeURIComponent(code)}`;
      const outcome = routeForScan(await api.read(path, scanResultSchema));
      if (mine !== latest.current) return;
      if (outcome.kind === 'none') {
        refuse({ kind: 'nothing', code });
        return;
      }
      if (outcome.kind === 'open') {
        if (!isBuilt(outcome.route.name)) {
          refuse({ kind: 'notBuilt' });
          return;
        }
        scanAccepted();
        openRoute(outcome.route);
        return;
      }
      scanAccepted();
      setNotice({ kind: 'several', code, matches: outcome.matches });
    } catch (error) {
      if (mine === latest.current) refuse(noticeForFailure(error));
    }
  };

  const pickMatch = (route: AppRoute) => {
    if (!isBuilt(route.name)) {
      refuse({ kind: 'notBuilt' });
      return;
    }
    setNotice(undefined);
    openRoute(route);
  };

  return { notice, lastCode, setNotice, handleScan, pickMatch };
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
    case 'failed':
      return { key: 'floor.home.scanFailed' };
    case 'notBuilt':
      return { key: 'floor.off.notBuilt' };
    case 'cameraRefused':
      return { key: 'floor.dock.device.cameraRefused' };
  }
}

/** What the last scan found when it did not open a screen; several matches are listed to pick from. */
function ScanNoticeCard({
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

/** The queue as the mockup draws it. Its counts come with the gate pass inbox, so it is turned off. */
function QueueCard() {
  const items = [
    { labelKey: 'floor.home.queue.gatePasses', text: NO_COUNT },
    { labelKey: 'floor.home.queue.vehicles', text: NO_COUNT },
    { labelKey: 'floor.home.queue.arriving', text: NO_COUNT },
    { labelKey: 'floor.home.queue.gateOut', text: NO_COUNT },
  ] as const;
  return (
    <FieldCard labelKey="floor.home.queue.title">
      <StatusTag
        tone="neutral"
        labelKey="floor.home.queueWaiting"
        values={{ count: NO_COUNT, minutes: NO_COUNT }}
      />
      <LabelValueGrid items={items} />
      <MessageText messageKey="floor.off.withInbox" variant="support" />
    </FieldCard>
  );
}

/** A shortcut that works once its screen is built, and says "Not built yet" until then. */
function ShortcutButton({
  labelKey,
  route,
  open,
}: {
  labelKey: MessageKey;
  route: AppRoute;
  open: (route: AppRoute) => void;
}) {
  return (
    <FieldButton
      labelKey={labelKey}
      onPress={isBuilt(route.name) ? () => open(route) : undefined}
    />
  );
}

/** The queue, the inbox, the four shortcuts and the "Scan anything" card, in the mockup's order. */
function HomeShortcuts({ open }: { open: (route: AppRoute) => void }) {
  return (
    <>
      <QueueCard />
      <FieldButton
        labelKey="floor.home.openInbox"
        tone="primary"
        offReasonKey="floor.off.withInbox"
      />
      <ButtonRow>
        <ShortcutButton labelKey="floor.home.receive" route={{ name: 'receive' }} open={open} />
        <ShortcutButton labelKey="floor.home.putaway" route={{ name: 'putaway' }} open={open} />
      </ButtonRow>
      <ButtonRow>
        <ShortcutButton labelKey="floor.home.stockLookup" route={{ name: 'lookup' }} open={open} />
        <FieldButton labelKey="floor.home.rfidSweep" offReasonKey="floor.off.noHardware" />
      </ButtonRow>
      <FieldCard labelKey="floor.home.scan.title">
        <MessageText messageKey="floor.home.scan.body" variant="support" />
        <MessageText messageKey="floor.home.scanAnything.off" variant="support" />
      </FieldCard>
    </>
  );
}

/** The home of the field app, laid out as MOB-Home. */
export function Home({ person, device, connection, push, onSignOut }: ScreenProps) {
  const { t } = useMobileUi();
  const time = useMinuteClock();
  const name = useEmployeeName(person.employeeCode);
  const [menuOpen, setMenuOpen] = useState(false);
  const { notice, lastCode, setNotice, handleScan, pickMatch } = useScanHandling(connection, push);

  return (
    <FloorFrame
      titleKey="floor.home.greeting"
      titleValues={{ name }}
      subtitleKey="floor.home.subtitle"
      subtitleValues={{ gate: device.deviceGateName }}
      placeText={t('floor.frame.status', { time, unit: device.deviceUnitCode })}
      connection={connection}
      leading={{ kind: 'menu', onPress: () => setMenuOpen((open) => !open) }}
      trailing={{ labelKey: 'floor.frame.notifications', offReasonKey: 'floor.off.withInbox' }}
      dock={
        <ScanDock
          onScan={(code) => void handleScan(code)}
          lastCode={lastCode}
          placeholderKey="floor.home.scan.hint"
          camera={(onCode) => (
            <BarcodeCamera
              onCode={onCode}
              onRefused={() => setNotice({ kind: 'cameraRefused' })}
              style={StyleSheet.absoluteFill}
            />
          )}
          rfidOffReasonKey="floor.off.noHardware"
        />
      }
    >
      <MenuSheet visible={menuOpen} onClose={() => setMenuOpen(false)} titleKey="shell.user.menu">
        <MessageText
          messageKey="shell.signIn.employeeCode"
          values={{ code: person.employeeCode }}
        />
        <FieldButton labelKey="shell.user.signOut" onPress={onSignOut} />
      </MenuSheet>
      {notice !== undefined && <ScanNoticeCard notice={notice} onPick={pickMatch} />}
      <HomeShortcuts open={push} />
    </FloorFrame>
  );
}
