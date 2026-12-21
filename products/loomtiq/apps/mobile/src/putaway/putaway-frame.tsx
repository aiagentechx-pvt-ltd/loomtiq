import type { ReactNode } from 'react';
import { BigReadout, FieldCard, FloorFrame, MessageText, useMobileUi } from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';
import type { ScreenProps } from '../navigation/routes';

interface FrameProps extends Pick<ScreenProps, 'back' | 'connection' | 'device'> {
  /** Where the worker is in the queue; none while it loads, is empty or failed, so the title has no "0 of 0". */
  place?: { position: number; total: number };
  dock?: ReactNode;
  children: ReactNode;
}

/** The page of the screen: the status strip, the title "Putaway · 1 of 2" and the scan dock. */
export function PutawayFrame({ back, connection, device, place, dock, children }: FrameProps) {
  const { t } = useMobileUi();
  const time = useMinuteClock();
  return (
    <FloorFrame
      titleKey={place === undefined ? 'floor.home.putaway' : 'floor.putaway.title'}
      titleValues={place}
      placeText={t('floor.frame.status', { time, unit: device.deviceUnitCode })}
      connection={connection}
      leading={{ kind: 'back', onPress: back }}
      dock={dock}
    >
      {children}
    </FloorFrame>
  );
}

/** The unit put away last, shown above the next one. */
export function DoneCard({ code }: { code: string | undefined }) {
  if (code === undefined) return null;
  return (
    <FieldCard tone="ok">
      <MessageText messageKey="floor.putaway.done" />
      <BigReadout text={code} />
    </FieldCard>
  );
}

export function LooseLines({ count }: { count: number }) {
  if (count === 0) return null;
  return count === 1 ? (
    <MessageText messageKey="floor.putaway.looseLines.one" variant="support" />
  ) : (
    <MessageText messageKey="floor.putaway.looseLines.many" values={{ count }} variant="support" />
  );
}
