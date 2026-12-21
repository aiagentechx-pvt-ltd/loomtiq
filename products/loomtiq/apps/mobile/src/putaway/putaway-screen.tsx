import { useState } from 'react';
import { FieldCard, MessageText } from '@loomtiq/mobile-ui';
import type { ScreenProps } from '../navigation/routes';
import { DoneCard, LooseLines, PutawayFrame } from './putaway-frame';
import { useBusinessDate, useQueue } from './putaway-queue';
import { skipUnit, splitQueue, unitToTake } from './putaway-steps';
import { UnitPutaway } from './unit-putaway';

/** The queue of units waiting for put-away, one at a time, as MOB-Putaway lays it out. */
export function PutawayScreen({ back, connection, device }: ScreenProps) {
  const [round, setRound] = useState(0);
  const [skipped, setSkipped] = useState<ReadonlySet<string>>(new Set());
  const [lastPutAway, setLastPutAway] = useState<string>();
  const queue = useQueue(round);
  const businessDate = useBusinessDate();
  const frame = { back, connection, device };

  if (queue.kind !== 'ready') {
    const key = queue.kind === 'loading' ? 'floor.putaway.loading' : 'floor.putaway.failed';
    return (
      <PutawayFrame {...frame} titleValues={{ position: 0, total: 0 }}>
        <DoneCard code={lastPutAway} />
        <MessageText messageKey={key} />
      </PutawayFrame>
    );
  }
  const { units, looseLines } = splitQueue(queue.rows);
  const next = unitToTake(units, skipped);
  if (next === undefined) {
    return (
      <PutawayFrame {...frame} titleValues={{ position: 0, total: 0 }}>
        <DoneCard code={lastPutAway} />
        <FieldCard>
          <MessageText messageKey="floor.putaway.empty" />
        </FieldCard>
        <LooseLines count={looseLines} />
      </PutawayFrame>
    );
  }
  return (
    <UnitPutaway
      key={next.unit.handlingUnit.id}
      {...frame}
      unit={next.unit}
      position={next.position}
      total={units.length}
      looseLines={looseLines}
      lastPutAway={lastPutAway}
      businessDate={businessDate}
      onPutAway={(code) => {
        setLastPutAway(code);
        setRound((before) => before + 1);
      }}
      onSkip={() => setSkipped(skipUnit(skipped, next.unit.handlingUnit.id, units.length))}
    />
  );
}
