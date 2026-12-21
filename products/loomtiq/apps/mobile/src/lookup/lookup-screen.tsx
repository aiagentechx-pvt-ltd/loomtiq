import { useState } from 'react';
import { handlingUnitViewSchema, inventoryReadPaths } from '@loomtiq/contracts';
import { FieldApiError, FieldApiErrorKind } from '@loomtiq/mobile-kit';
import { FloorFrame, MessageText, useMobileUi } from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';
import type { AppRoute, ScreenProps } from '../navigation/routes';
import {
  FieldScanDock,
  noticeForFailure,
  ScanNoticeCard,
  useScanHandling,
  type ScanNotice,
} from '../scan/scan-handling';
import { ReferenceView } from './place-card';
import { UnitCard } from './unit-card';
import { useRead } from './use-read';

type UnitRoute = Extract<AppRoute, { handlingUnitId: string }>;

/** What the screen shows. A scan of the same thing again is a new round, so it is read afresh. */
interface Target {
  route: ScreenProps['route'];
  round: number;
}

/** A unit that does not exist says "Nothing matches" with the code the person scanned. */
function noticeForUnitFailure(error: unknown, code: string): ScanNotice {
  if (error instanceof FieldApiError && error.kind === FieldApiErrorKind.notFound) {
    return { kind: 'nothing', code };
  }
  return noticeForFailure(error);
}

/** The card of a scanned unit once its own read of this round has answered; until then, loading. */
function UnitView({
  route,
  round,
  onPick,
}: {
  route: UnitRoute;
  round: number;
  onPick: (route: AppRoute) => void;
}) {
  const path = inventoryReadPaths.handlingUnit.replace('{handlingUnitId}', route.handlingUnitId);
  const unit = useRead(path, round, handlingUnitViewSchema);
  if (unit.kind === 'loading') return <MessageText messageKey="floor.lookup.loading" />;
  if (unit.kind === 'failed') {
    return <ScanNoticeCard notice={noticeForUnitFailure(unit.error, route.code)} onPick={onPick} />;
  }
  return <UnitCard view={unit.value} />;
}

/** The stock lookup of the field app, laid out as MOB-Lookup, for a scanned unit, place, variant or lot. */
export function LookupScreen({ route, device, connection, back }: ScreenProps) {
  const { t } = useMobileUi();
  const time = useMinuteClock();
  const [target, setTarget] = useState<Target>({ route, round: 0 });
  const { notice, lastCode, setNotice, handleScan, pickMatch } = useScanHandling(
    connection,
    (opened) => setTarget((before) => ({ route: opened, round: before.round + 1 })),
  );

  return (
    <FloorFrame
      titleKey="floor.lookup.title"
      subtitleKey="floor.lookup.hint"
      placeText={t('floor.frame.status', { time, unit: device.deviceUnitCode })}
      connection={connection}
      leading={{ kind: 'back', onPress: back }}
      dock={
        <FieldScanDock
          onScan={(code) => void handleScan(code)}
          lastCode={lastCode}
          placeholderKey="floor.lookup.hint"
          onCameraRefused={() => setNotice({ kind: 'cameraRefused' })}
        />
      }
    >
      {notice !== undefined && <ScanNoticeCard notice={notice} onPick={pickMatch} />}
      {'handlingUnitId' in target.route ? (
        <UnitView route={target.route} round={target.round} onPick={pickMatch} />
      ) : (
        <ReferenceView route={target.route} round={target.round} onPick={pickMatch} />
      )}
    </FloorFrame>
  );
}
