import { useEffect, useRef, useState } from 'react';
import { FieldButton, FieldCard, MessageText } from '@loomtiq/mobile-ui';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import type { ScreenProps } from '../navigation/routes';
import { DoneCard, LooseLines, PutawayFrame, type LastPutAway } from './putaway-frame';
import { useBusinessDate, useQueue, type QueueLoad } from './putaway-queue';
import { skipUnit, splitQueue, unitToTake } from './putaway-steps';
import { UnitPutaway } from './unit-putaway';
import { forgetGoneUnits, type UnansweredSends } from './use-unit-putaway';

type Frame = Pick<ScreenProps, 'back' | 'connection' | 'device'>;

/** The queue is not there to show yet: it loads, or could not be read and can be read again. */
function QueueNotReady({
  frame,
  load,
  lastPutAway,
  onTryAgain,
}: {
  frame: Frame;
  load: Exclude<QueueLoad, { kind: 'ready' }>;
  lastPutAway: LastPutAway | undefined;
  onTryAgain: () => void;
}) {
  return (
    <PutawayFrame {...frame}>
      <DoneCard unit={lastPutAway} />
      {load.kind === 'loading' ? (
        <MessageText messageKey="floor.putaway.loading" />
      ) : (
        <>
          <MessageText messageKey="floor.putaway.failed" />
          <FieldButton labelKey="floor.putaway.tryAgain" onPress={onTryAgain} />
        </>
      )}
    </PutawayFrame>
  );
}

function NothingWaits({
  frame,
  looseLines,
  lastPutAway,
}: {
  frame: Frame;
  looseLines: number;
  lastPutAway: LastPutAway | undefined;
}) {
  return (
    <PutawayFrame {...frame}>
      <DoneCard unit={lastPutAway} />
      <FieldCard>
        <MessageText messageKey="floor.putaway.empty" />
      </FieldCard>
      <LooseLines count={looseLines} />
    </PutawayFrame>
  );
}

/** The queue of units waiting for put-away, one at a time, as MOB-Putaway lays it out. */
export function PutawayScreen({ back, connection, device }: ScreenProps) {
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  /** Counts the skips: a skipped unit shown again (it is the only one) starts with clean steps. */
  const [skips, setSkips] = useState(0);
  const [lastPutAway, setLastPutAway] = useState<LastPutAway>();
  const unanswered = useRef<UnansweredSends>(new Map());
  const { load, round, reread, restart } = useQueue();
  const { businessDate, readDateNow } = useBusinessDate(round);
  useWhenConnectionReturns(connection, reread);
  useEffect(() => {
    if (load.kind === 'ready') forgetGoneUnits(unanswered.current, splitQueue(load.rows).units);
  }, [load]);
  const frame = { back, connection, device };

  if (load.kind !== 'ready') {
    return (
      <QueueNotReady frame={frame} load={load} lastPutAway={lastPutAway} onTryAgain={restart} />
    );
  }
  const { units, looseLines } = splitQueue(load.rows);
  const next = unitToTake(units, skipped);
  if (next === undefined) {
    return <NothingWaits frame={frame} looseLines={looseLines} lastPutAway={lastPutAway} />;
  }
  const unitId = next.unit.handlingUnit.id;
  return (
    <UnitPutaway
      key={`${unitId}:${skips}`}
      {...frame}
      unit={next.unit}
      position={next.position}
      total={units.length}
      looseLines={looseLines}
      lastPutAway={lastPutAway}
      businessDate={businessDate}
      readDateNow={readDateNow}
      unanswered={unanswered.current}
      onPutAway={(unit) => {
        setLastPutAway(unit);
        restart();
      }}
      onSkip={() => {
        setSkipped(skipUnit(skipped, unitId, units));
        setSkips((before) => before + 1);
        reread();
      }}
      onRetryDate={reread}
    />
  );
}
