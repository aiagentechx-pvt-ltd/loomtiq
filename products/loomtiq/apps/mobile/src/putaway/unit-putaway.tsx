import type { PutAwaySuggestion } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import type { Reachability } from '@loomtiq/mobile-kit';
import {
  BigReadout,
  DataText,
  FieldButton,
  FieldCard,
  LabelValueGrid,
  MessageText,
  StepList,
  useMobileUi,
  type Step,
  type StepState,
} from '@loomtiq/mobile-ui';
import { NoticeCard } from '../commands/notice-card';
import type { ScreenProps } from '../navigation/routes';
import { FieldScanDock } from '../scan/scan-handling';
import { DoneCard, LooseLines, PutawayFrame, type LastPutAway } from './putaway-frame';
import { wordsNotice } from './putaway-notices';
import type { BusinessDateLoad, ReadDateNow } from './putaway-queue';
import {
  currentStep,
  differsFromSuggestion,
  placeCode,
  stepStates,
  type HandlingUnitRow,
  type PutawayProgress,
} from './putaway-steps';
import { takeDetail } from './take-detail';
import type { SuggestionLoad, SuggestionState } from './use-suggestion';
import { useUnitPutaway, type UnansweredSends } from './use-unit-putaway';

const NO_VALUE = '—';

function binCode({ bin }: PutawayProgress): string | undefined {
  return bin === null ? undefined : placeCode(bin);
}

function scanBinStep(suggestedCode: string | undefined, state: StepState): Step {
  return suggestedCode === undefined
    ? { labelKey: 'floor.putaway.scanBinHint', state }
    : { labelKey: 'floor.putaway.scanBin', labelValues: { code: suggestedCode }, state };
}

function stepList(
  unit: HandlingUnitRow,
  progress: PutawayProgress,
  suggestedCode: string | undefined,
): Step[] {
  const states = stepStates(progress);
  const bin = binCode(progress);
  const unitCode = unit.handlingUnit.code;
  return [
    states.scanUnit === 'done'
      ? { labelKey: 'floor.putaway.scanned', labelValues: { code: unitCode }, state: 'done' }
      : {
          labelKey: 'floor.putaway.scanUnit',
          labelValues: { code: unitCode },
          state: states.scanUnit,
        },
    bin === undefined
      ? scanBinStep(suggestedCode, states.scanBin)
      : { labelKey: 'floor.putaway.scanned', labelValues: { code: bin }, state: states.scanBin },
    { labelKey: 'floor.putaway.confirmDrop', state: states.confirm },
  ];
}

type SuggestedPlace = NonNullable<PutAwaySuggestion['place']>;
type WithoutPlace = Exclude<SuggestionLoad, { kind: 'place' }>;
type Translate = ReturnType<typeof useMobileUi>['t'];
const WORDS_SEPARATOR = ' · ';

const NO_PLACE_WORDS: Record<NonNullable<PutAwaySuggestion['noPlace']>, MessageKey> = {
  no_zone_takes_status: 'floor.putaway.suggest.noPlace.no_zone_takes_status',
  every_place_full: 'floor.putaway.suggest.noPlace.every_place_full',
  nothing_free: 'floor.putaway.suggest.noPlace.nothing_free',
};

const REASON_WORDS: Record<SuggestedPlace['reasonKeys'][number], MessageKey> = {
  zone_matches_status: 'floor.putaway.suggest.reason.zone_matches_status',
  has_room: 'floor.putaway.suggest.reason.has_room',
  no_limit: 'floor.putaway.suggest.reason.no_limit',
};

/** Why the card has no suggested bin to show. */
function noSuggestionWords(load: WithoutPlace, offline: boolean): MessageKey {
  if (offline) return 'floor.putaway.suggest.offline';
  if (load.kind === 'noPlace') return NO_PLACE_WORDS[load.reason];
  return load.kind === 'loading' ? 'floor.putaway.suggest.reading' : 'floor.putaway.suggest.failed';
}

interface PutInCardProps {
  load: SuggestionLoad;
  offline: boolean;
  /** The bin scanned so far: shown when no place is suggested. */
  bin: string | undefined;
}

/** The zone and the reasons of a suggested place, as one line. */
function placeWords(place: SuggestedPlace, t: Translate): string {
  const zone =
    place.zoneKey === null ? [] : [t('floor.putaway.suggest.zone', { zone: place.zoneKey })];
  return [...zone, ...place.reasonKeys.map((reason) => t(REASON_WORDS[reason]))].join(
    WORDS_SEPARATOR,
  );
}

/** The "Put it in" card: the suggested bin with its zone and reasons, muted until a bin is scanned. */
function PutInCard({ load, offline, bin }: PutInCardProps) {
  const { t } = useMobileUi();
  return (
    <FieldCard tone={bin === undefined ? 'plain' : 'accent'} labelKey="floor.putaway.putIn">
      <BigReadout text={load.kind === 'place' ? load.place.code : (bin ?? NO_VALUE)} size="large" />
      <LabelValueGrid
        items={[
          { labelKey: 'floor.putaway.aisleRack', text: NO_VALUE },
          { labelKey: 'floor.putaway.levelSlot', text: NO_VALUE },
        ]}
      />
      {load.kind === 'place' ? (
        <DataText text={placeWords(load.place, t)} size="small" />
      ) : (
        <MessageText messageKey={noSuggestionWords(load, offline)} variant="support" />
      )}
    </FieldCard>
  );
}

interface ConfirmState {
  connection: Reachability;
  sending: boolean;
  /** An earlier send of this put-away has no answer yet: it is sent again as it was, with its own date. */
  resend: boolean;
  businessDate: BusinessDateLoad;
}

const DATE_REASONS: Record<BusinessDateLoad['kind'], MessageKey | undefined> = {
  loading: 'floor.putaway.off.dateLoading',
  failed: 'floor.putaway.off.dateFailed',
  none: 'floor.putaway.off.noBranchDate',
  date: undefined,
};

/** Why Confirm is off, or nothing when it may be pressed. */
function confirmOffReason({
  connection,
  sending,
  resend,
  businessDate,
}: ConfirmState): MessageKey | undefined {
  if (sending) return 'floor.putaway.off.sending';
  if (connection === 'offline') return 'floor.off.needsNetwork';
  return resend ? undefined : DATE_REASONS[businessDate.kind];
}

interface BinFullState {
  load: SuggestionLoad;
  offline: boolean;
  sending: boolean;
  resend: boolean;
}

/** Why "Bin full" is off, or nothing when there is a shown bin to turn down. */
function binFullOffReason({
  load,
  offline,
  sending,
  resend,
}: BinFullState): MessageKey | undefined {
  if (sending) return 'floor.putaway.off.sending';
  if (resend) return 'floor.putaway.locked';
  return load.kind === 'place' ? undefined : noSuggestionWords(load, offline);
}

/** The scanned bin is not the suggested one: a warning, never a stop, because the server decides the zone. */
function DifferentBinWarning({
  bin,
  suggested,
}: {
  bin: PutawayProgress['bin'];
  suggested: SuggestedPlace | undefined;
}) {
  if (suggested === undefined || !differsFromSuggestion(bin, suggested.id)) return null;
  return (
    <FieldCard tone="warning">
      <MessageText messageKey="floor.putaway.suggest.different" values={{ path: suggested.path }} />
    </FieldCard>
  );
}

function BinFullButton({
  suggestion,
  sending,
  resend,
}: {
  suggestion: SuggestionState;
  sending: boolean;
  resend: boolean;
}) {
  const { load, offline, another } = suggestion;
  return (
    <FieldButton
      labelKey="floor.putaway.binFull"
      onPress={() => {
        if (load.kind === 'place') another(load.place.id);
      }}
      offReasonKey={binFullOffReason({ load, offline, sending, resend })}
    />
  );
}

interface UnitPutawayProps extends Pick<ScreenProps, 'back' | 'connection' | 'device'> {
  unit: HandlingUnitRow;
  position: number;
  total: number;
  looseLines: number;
  lastPutAway: LastPutAway | undefined;
  businessDate: BusinessDateLoad;
  readDateNow: ReadDateNow;
  unanswered: UnansweredSends;
  onPutAway: (unit: LastPutAway) => void;
  onSkip: () => void;
  onRetryDate: () => void;
}

/** One put-away: scan the unit, scan the bin, confirm. It is keyed by the unit, so a new unit starts clean. */
export function UnitPutaway(props: UnitPutawayProps) {
  const { unit, position, total, connection, businessDate } = props;
  const { t } = useMobileUi();
  const { progress, notice, setNotice, lastCode, handleScan, confirm, sending, suggestion } =
    useUnitPutaway(props);
  const { load, offline } = suggestion;
  const suggested = load.kind === 'place' ? load.place : undefined;
  const resend = props.unanswered.has(unit.handlingUnit.id);
  const step = currentStep(progress);
  return (
    <PutawayFrame
      back={props.back}
      connection={connection}
      device={props.device}
      place={{ position, total }}
      dock={
        <FieldScanDock
          onScan={(code) => void handleScan(code)}
          lastCode={lastCode}
          placeholderKey={
            step === 'scanUnit' ? 'floor.putaway.scanUnitHint' : 'floor.putaway.scanBinHint'
          }
          onCameraRefused={() => setNotice(wordsNotice('floor.dock.device.cameraRefused'))}
        />
      }
    >
      <DoneCard unit={props.lastPutAway} />
      <FieldCard labelKey="floor.putaway.take">
        <BigReadout text={unit.handlingUnit.code} />
        <DataText text={takeDetail(unit, t)} />
      </FieldCard>
      <PutInCard load={load} offline={offline} bin={binCode(progress)} />
      <DifferentBinWarning bin={progress.bin} suggested={suggested} />
      <FieldCard>
        <StepList steps={stepList(unit, progress, suggested?.code)} />
      </FieldCard>
      {notice !== undefined && <NoticeCard notice={notice} />}
      {step === 'confirm' && (
        <FieldButton
          labelKey="floor.putaway.confirmDrop"
          tone="primary"
          onPress={() => void confirm()}
          offReasonKey={confirmOffReason({ connection, sending, resend, businessDate })}
        />
      )}
      {step === 'confirm' && businessDate.kind === 'failed' && !resend && (
        <FieldButton labelKey="floor.putaway.tryAgain" onPress={props.onRetryDate} />
      )}
      <FieldButton
        labelKey="floor.putaway.skip"
        onPress={props.onSkip}
        offReasonKey={sending ? 'floor.putaway.off.sending' : undefined}
      />
      <BinFullButton suggestion={suggestion} sending={sending} resend={resend} />
      <LooseLines count={props.looseLines} />
    </PutawayFrame>
  );
}
