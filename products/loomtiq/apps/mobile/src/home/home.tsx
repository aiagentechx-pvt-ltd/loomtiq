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
import {
  FieldScanDock,
  routeForAnyCode,
  ScanNoticeCard,
  useScanHandling,
} from '../scan/scan-handling';
import { GrantedScreens } from './granted-screens';
import { greetingKey } from './greeting-key';
import { NO_FIGURE, useQueueFigures } from './use-queue-figures';

/** The auth routes are the only ones served without the `/v1` prefix. */
const AUTH_CONTEXT_PATH = '/auth/context';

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

/** What waits at the branch. No pass is approved yet, so the passes to approve are turned off. */
function QueueCard({ figures }: Pick<ReturnType<typeof useQueueFigures>, 'figures'>) {
  const items = [{ labelKey: 'floor.home.queue.gatePasses', text: NO_FIGURE }, ...figures] as const;
  return (
    <FieldCard labelKey="floor.home.queue.title">
      <StatusTag
        tone="neutral"
        labelKey="floor.home.queueWaiting"
        values={{ count: NO_FIGURE, minutes: NO_FIGURE }}
      />
      <LabelValueGrid items={items} />
      <MessageText messageKey="floor.off.withApprovals" variant="support" />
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
function HomeShortcuts({
  connection,
  open,
}: Pick<ScreenProps, 'connection'> & { open: (route: AppRoute) => void }) {
  const { figures, seesGate } = useQueueFigures(connection);
  return (
    <>
      <QueueCard figures={figures} />
      {seesGate && (
        <FieldButton
          labelKey="floor.home.openInbox"
          tone="primary"
          onPress={() => open({ name: 'gatePasses' })}
        />
      )}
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
  const { notice, lastCode, setNotice, handleScan, pickMatch } = useScanHandling(
    connection,
    push,
    routeForAnyCode,
  );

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
      trailing={{ labelKey: 'floor.frame.notifications', offReasonKey: 'floor.off.withApprovals' }}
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
      <HomeShortcuts connection={connection} open={push} />
    </FloorFrame>
  );
}
