import { useCallback, useState } from 'react';
import type { HandlingUnitView } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import {
  BigReadout,
  FieldButton,
  FieldCard,
  FloorFrame,
  LabelValueGrid,
  MessageText,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';
import { NoticeCard } from '../commands/notice-card';
import { wordsNotice } from '../commands/send-failure';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import type { ScreenProps } from '../navigation/routes';
import { useBackPress } from '../navigation/use-back-press';
import { useBusinessDate, type BusinessDateLoad } from '../putaway/putaway-queue';
import { placeCode, type ScannedPlace } from '../putaway/putaway-steps';
import { FieldScanDock } from '../scan/scan-handling';
import { useMoveUnit, type SavedMove, type UnansweredMoves } from './use-move-unit';

const NO_VALUE = '—';

const DATE_REASONS: Record<BusinessDateLoad['kind'], MessageKey | undefined> = {
  loading: 'floor.putaway.off.dateLoading',
  failed: 'floor.putaway.off.dateFailed',
  none: 'floor.lookup.move.off.noBranchDate',
  date: undefined,
};

interface MoveUnitProps extends Pick<ScreenProps, 'back' | 'connection' | 'device'> {
  unit: HandlingUnitView;
  unanswered: UnansweredMoves;
  onMoved: (move: SavedMove) => void;
  onForbidden: () => void;
}

/** The unit, where it is and where it goes. */
function MoveCard({ unit, bin }: { unit: HandlingUnitView; bin: ScannedPlace | undefined }) {
  return (
    <FieldCard>
      <BigReadout text={unit.code} />
      <LabelValueGrid
        items={[
          { labelKey: 'floor.lookup.move.from', text: unit.location?.code ?? NO_VALUE },
          { labelKey: 'floor.lookup.move.to', text: bin === undefined ? NO_VALUE : placeCode(bin) },
        ]}
      />
      {unit.parent !== null && (
        <MessageText
          messageKey="floor.lookup.move.leavesParent"
          values={{ parent: unit.parent.code }}
        />
      )}
      {bin === undefined && <MessageText messageKey="floor.lookup.move.scanBin" />}
    </FieldCard>
  );
}

/** One move from the lookup: scan the bin, confirm. `back` returns to the unit's card. */
export function MoveUnit(props: MoveUnitProps) {
  const { unit, connection, device, unanswered } = props;
  const { t } = useMobileUi();
  const time = useMinuteClock();
  const [dateRound, setDateRound] = useState(0);
  const readDateAgain = useCallback(() => setDateRound((before) => before + 1), []);
  useWhenConnectionReturns(connection, readDateAgain);
  const businessDate = useBusinessDate(dateRound);
  const { bin, notice, setNotice, lastCode, handleScan, confirm, sending, leave } = useMoveUnit({
    ...props,
    businessDate,
  });
  useBackPress(leave);
  // A move sent before goes again as it was, with its own date.
  const resend = unanswered.has(unit.id);

  const confirmOffReason = (): MessageKey | undefined => {
    if (sending) return 'floor.lookup.move.off.sending';
    if (connection === 'offline') return 'floor.off.needsNetwork';
    return resend ? undefined : DATE_REASONS[businessDate.kind];
  };

  return (
    <FloorFrame
      titleKey="floor.lookup.moveToBin"
      placeText={t('floor.frame.status', { time, unit: device.deviceUnitCode })}
      connection={connection}
      leading={{ kind: 'back', onPress: leave }}
      dock={
        <FieldScanDock
          onScan={(code) => void handleScan(code)}
          lastCode={lastCode}
          placeholderKey="floor.lookup.move.scanBin"
          onCameraRefused={() => setNotice(wordsNotice('floor.dock.device.cameraRefused'))}
        />
      }
    >
      <MoveCard unit={unit} bin={bin} />
      {notice !== undefined && <NoticeCard notice={notice} />}
      {bin !== undefined && (
        <FieldButton
          labelKey="floor.lookup.move.confirm"
          tone="primary"
          onPress={() => void confirm()}
          offReasonKey={confirmOffReason()}
        />
      )}
      {bin !== undefined && businessDate.kind === 'failed' && !resend && (
        <FieldButton labelKey="floor.putaway.tryAgain" onPress={readDateAgain} />
      )}
    </FloorFrame>
  );
}
