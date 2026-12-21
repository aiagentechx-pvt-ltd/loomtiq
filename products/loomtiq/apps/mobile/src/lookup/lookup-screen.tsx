import { useEffect, useState } from 'react';
import {
  handlingUnitViewSchema,
  inventoryReadPaths,
  type HandlingUnitView,
} from '@loomtiq/contracts';
import { FieldApiError, FieldApiErrorKind } from '@loomtiq/mobile-kit';
import { FieldCard, FloorFrame, MessageText, useMobileUi } from '@loomtiq/mobile-ui';
import { useFieldApi } from '../api/field-api-context';
import { useMinuteClock } from '../clock/use-minute-clock';
import type { ScreenProps } from '../navigation/routes';
import {
  FieldScanDock,
  noticeForFailure,
  ScanNoticeCard,
  useScanHandling,
  type ScanNotice,
} from '../scan/scan-handling';
import { UnitCard } from './unit-card';

type UnitLoad =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'ready'; view: HandlingUnitView }
  | { kind: 'notice'; notice: ScanNotice };

/** A scan of the same unit again is a new round, so the card is read afresh. */
interface Target {
  handlingUnitId: string | undefined;
  /** The code the person scanned, kept with the unit it found so a late "not found" names its own code. */
  code: string | undefined;
  round: number;
}

/** A unit that does not exist says "Nothing matches" with the code the person scanned. */
function noticeForUnitFailure(error: unknown, code: string): ScanNotice {
  if (error instanceof FieldApiError && error.kind === FieldApiErrorKind.notFound) {
    return { kind: 'nothing', code };
  }
  return noticeForFailure(error);
}

/** The handling unit named by the target; a newer target or leaving the screen drops an older answer. */
function useUnit(target: Target): UnitLoad {
  const api = useFieldApi();
  const [load, setLoad] = useState<UnitLoad>({ kind: 'idle' });
  const { handlingUnitId, code, round } = target;
  useEffect(() => {
    if (handlingUnitId === undefined) return undefined;
    let current = true;
    setLoad({ kind: 'loading' });
    const path = inventoryReadPaths.handlingUnit.replace('{handlingUnitId}', handlingUnitId);
    api.read(path, handlingUnitViewSchema).then(
      (view) => {
        if (current) setLoad({ kind: 'ready', view });
      },
      (error: unknown) => {
        if (current) {
          setLoad({
            kind: 'notice',
            notice: noticeForUnitFailure(error, code ?? handlingUnitId),
          });
        }
      },
    );
    return () => {
      current = false;
    };
  }, [api, handlingUnitId, code, round]);
  return load;
}

function targetOf(route: ScreenProps['route']): Target {
  if (!('handlingUnitId' in route)) return { handlingUnitId: undefined, code: undefined, round: 0 };
  return { handlingUnitId: route.handlingUnitId, code: route.code, round: 0 };
}

/** The stock lookup of the field app, laid out as MOB-Lookup, for a scanned handling unit. */
export function LookupScreen({ route, device, connection, back }: ScreenProps) {
  const { t } = useMobileUi();
  const time = useMinuteClock();
  const [target, setTarget] = useState<Target>(() => targetOf(route));
  const { notice, lastCode, setNotice, handleScan, pickMatch } = useScanHandling(
    connection,
    (opened) => {
      if ('handlingUnitId' in opened) {
        setTarget((before) => ({
          handlingUnitId: opened.handlingUnitId,
          code: opened.code,
          round: before.round + 1,
        }));
      }
    },
  );
  const load = useUnit(target);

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
      {load.kind === 'idle' && (
        <FieldCard>
          <MessageText messageKey="floor.lookup.hint" />
        </FieldCard>
      )}
      {load.kind === 'loading' && <MessageText messageKey="floor.lookup.loading" />}
      {load.kind === 'notice' && <ScanNoticeCard notice={load.notice} onPick={pickMatch} />}
      {load.kind === 'ready' && <UnitCard view={load.view} />}
    </FloorFrame>
  );
}
