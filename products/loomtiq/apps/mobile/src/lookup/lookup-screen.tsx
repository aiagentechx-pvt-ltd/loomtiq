import { useEffect, useState } from 'react';
import {
  handlingUnitViewSchema,
  inventoryReadPaths,
  type HandlingUnitView,
} from '@loomtiq/contracts';
import { FieldApiError, FieldApiErrorKind } from '@loomtiq/mobile-kit';
import { FieldCard, FloorFrame, MessageText, useMobileUi } from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';
import type { AppRoute, ScreenProps } from '../navigation/routes';
import {
  FieldScanDock,
  noticeForFailure,
  ScanNoticeCard,
  useScanHandling,
  type ScanNotice,
} from '../scan/scan-handling';
import { heldForText, type HoldReasonsLoad } from './hold-reasons';
import { HoldUnit } from './hold-unit';
import { useLastResult } from './last-result';
import { MoveUnit } from './move-unit';
import { ReferenceView } from './place-card';
import { UnitCard, type UnitActions } from './unit-card';
import { useRead } from './use-read';
import { useUnitActions, type SavedCardChange } from './use-unit-actions';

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
  onRead,
  holdReasons,
  actionsFor,
}: {
  route: UnitRoute;
  round: number;
  onPick: (route: AppRoute) => void;
  onRead: (unit: HandlingUnitView) => void;
  holdReasons: HoldReasonsLoad;
  actionsFor: (unit: HandlingUnitView) => UnitActions;
}) {
  const path = inventoryReadPaths.handlingUnit.replace('{handlingUnitId}', route.handlingUnitId);
  const unit = useRead(path, round, handlingUnitViewSchema);
  const lastResult = useLastResult(route.code, round);
  useEffect(() => {
    if (unit.kind === 'ready') onRead(unit.value);
  }, [unit, onRead]);
  if (unit.kind === 'loading') return <MessageText messageKey="floor.lookup.loading" />;
  if (unit.kind === 'failed') {
    return <ScanNoticeCard notice={noticeForUnitFailure(unit.error, route.code)} onPick={onPick} />;
  }
  return (
    <UnitCard
      view={unit.value}
      actions={actionsFor(unit.value)}
      heldFor={heldForText(unit.value, holdReasons)}
      lastResult={lastResult}
    />
  );
}

/** Says what was just done to the unit on the card, or that an earlier send of it was saved. */
function SavedChangeCard({ doneKey, wasAlreadySaved }: SavedCardChange) {
  return (
    <FieldCard tone={wasAlreadySaved ? 'warning' : 'ok'}>
      <MessageText messageKey={wasAlreadySaved ? 'floor.send.alreadySaved' : doneKey} />
    </FieldCard>
  );
}

/** The stock lookup of the field app, laid out as MOB-Lookup, for a scanned unit, place, variant or lot. */
export function LookupScreen({ route, device, connection, push, back }: ScreenProps) {
  const { t } = useMobileUi();
  const time = useMinuteClock();
  const [target, setTarget] = useState<Target>({ route, round: 0 });
  const actions = useUnitActions(connection, () =>
    setTarget((before) => ({ ...before, round: before.round + 1 })),
  );
  const { notice, lastCode, setNotice, handleScan, pickMatch, dropScan } = useScanHandling(
    connection,
    (opened) => {
      // A gate pass leads to receiving, a screen of its own; what the lookup shows replaces its card.
      if (opened.name !== 'lookup') return push(opened);
      actions.cardChanged();
      setTarget((before) => ({ route: opened, round: before.round + 1 }));
    },
  );
  const { moveStep, holdStep, holdReasons, savedChange } = actions;

  if (moveStep !== undefined) {
    return <MoveUnit {...moveStep} connection={connection} device={device} />;
  }
  if (holdStep !== undefined) {
    const reasons = holdReasons.kind === 'ready' ? holdReasons.value.reasons : [];
    return <HoldUnit {...holdStep} reasons={reasons} connection={connection} device={device} />;
  }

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
        <>
          {savedChange !== undefined && <SavedChangeCard {...savedChange} />}
          <UnitView
            route={target.route}
            round={target.round}
            onPick={pickMatch}
            onRead={actions.unitRead}
            holdReasons={holdReasons}
            actionsFor={(unit) => actions.actionsFor(unit, dropScan)}
          />
        </>
      ) : (
        <ReferenceView route={target.route} round={target.round} onPick={pickMatch} />
      )}
    </FloorFrame>
  );
}
