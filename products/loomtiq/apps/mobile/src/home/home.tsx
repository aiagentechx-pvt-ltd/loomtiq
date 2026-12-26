import { useEffect, useState } from 'react';
import { workingContextSchema, type WorkingContext } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import {
  ButtonRow,
  FieldButton,
  FieldCard,
  FloorFrame,
  LabelValueGrid,
  MenuSheet,
  MessageText,
  StatusTag,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import { useFieldApi } from '../api/field-api-context';
import { useMinuteClock } from '../clock/use-minute-clock';
import { isBuilt } from '../navigation/built-routes';
import type { AppRoute, ScreenProps } from '../navigation/routes';
import { FieldScanDock, ScanNoticeCard, useScanHandling } from '../scan/scan-handling';
import { GrantedScreens } from './granted-screens';
import { greetingKey } from './greeting-key';

/** The auth routes are the only ones served without the `/v1` prefix. */
const AUTH_CONTEXT_PATH = '/auth/context';
/** Shown for a queue count while no inbox gives one. */
const NO_COUNT = '—';

/** The working context; undefined until it arrives, or if it cannot. */
function useWorkingContext(): WorkingContext | undefined {
  const api = useFieldApi();
  const [workingContext, setWorkingContext] = useState<WorkingContext>();
  useEffect(() => {
    let current = true;
    api.read(AUTH_CONTEXT_PATH, workingContextSchema).then(
      (loadedContext) => {
        if (current) setWorkingContext(loadedContext);
      },
      // The connection strip already reports a failed call; the greeting falls back to the code and the device's clock.
      () => {
        if (current) setWorkingContext(undefined);
      },
    );
    return () => {
      current = false;
    };
  }, [api]);
  return workingContext;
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
  const workingContext = useWorkingContext();
  const name = workingContext?.employee.name ?? person.employeeCode;
  const [menuOpen, setMenuOpen] = useState(false);
  const { notice, lastCode, setNotice, handleScan, pickMatch } = useScanHandling(connection, push);

  return (
    <FloorFrame
      // The status strip's clock redraws the home each minute, so an open home keeps up with the day.
      titleKey={greetingKey(new Date(), workingContext?.timeZone ?? undefined)}
      titleValues={{ name }}
      subtitleKey="floor.home.subtitle"
      subtitleValues={{ gate: device.deviceGateName }}
      placeText={t('floor.frame.status', { time, unit: device.deviceUnitCode })}
      connection={connection}
      leading={{ kind: 'menu', onPress: () => setMenuOpen((open) => !open) }}
      trailing={{ labelKey: 'floor.frame.notifications', offReasonKey: 'floor.off.withInbox' }}
      dock={
        <FieldScanDock
          onScan={(code) => void handleScan(code)}
          lastCode={lastCode}
          placeholderKey="floor.home.scan.hint"
          onCameraRefused={() => setNotice({ kind: 'cameraRefused' })}
        />
      }
    >
      <MenuSheet visible={menuOpen} onClose={() => setMenuOpen(false)} titleKey="shell.user.menu">
        <MessageText
          messageKey="shell.signIn.employeeCode"
          values={{ code: person.employeeCode }}
        />
        <GrantedScreens open={push} />
        <FieldButton labelKey="shell.user.signOut" onPress={onSignOut} />
      </MenuSheet>
      {notice !== undefined && <ScanNoticeCard notice={notice} onPick={pickMatch} />}
      <HomeShortcuts open={push} />
    </FloorFrame>
  );
}
