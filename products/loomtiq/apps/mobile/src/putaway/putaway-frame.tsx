import type { ReactNode } from 'react';
import type { MessageValues } from '@loomtiq/i18n';
import { BigReadout, FieldCard, FloorFrame, MessageText, useMobileUi } from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';
import type { ScreenProps } from '../navigation/routes';

interface FrameProps extends Pick<ScreenProps, 'back' | 'connection' | 'device'> {
  titleValues: MessageValues;
  dock?: ReactNode;
  children: ReactNode;
}

/** The page of the screen: the status strip, the title "Putaway · 1 of 2" and the scan dock. */
export function PutawayFrame({
  back,
  connection,
  device,
  titleValues,
  dock,
  children,
}: FrameProps) {
  const { t } = useMobileUi();
  const time = useMinuteClock();
  return (
    <FloorFrame
      titleKey="floor.putaway.title"
      titleValues={titleValues}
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
  return <MessageText messageKey="floor.putaway.looseLines" values={{ count }} variant="support" />;
}
