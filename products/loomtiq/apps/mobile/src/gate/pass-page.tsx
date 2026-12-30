import { useState, type ReactNode } from 'react';
import { workingContextSchema, type GatePassRegisterRow } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import { FloorFrame, StatusTag, TabRow, useMobileUi } from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';
import { NoticeCard } from '../commands/notice-card';
import type { Notice } from '../commands/send-failure';
import { useRead } from '../lookup/use-read';
import type { ScreenProps } from '../navigation/routes';
import { AUTH_CONTEXT_PATH } from '../putaway/putaway-queue';
import { PackingListCard } from './packing-list-card';
import { FactsCard, HistoryCard } from './pass-facts';
import { passTag } from './pass-words';
import { usePassSheet } from './use-pass-details';
import type { GatePassRoute } from './use-pass-scan';

const titleKeys = {
  inbound: 'floor.gate.check.title.in',
  outbound: 'floor.gate.check.title.out',
} as const satisfies Record<GatePassRoute['direction'], MessageKey>;

const views = ['checks', 'packingList', 'history'] as const;
type View = (typeof views)[number];
const viewLabels = {
  checks: 'floor.gate.check.checks',
  packingList: 'floor.gate.check.packingList',
  history: 'floor.gate.check.history',
} as const satisfies Record<View, MessageKey>;

export interface PassScreenProps extends ScreenProps {
  route: GatePassRoute;
}

/** A pass the register gave, and how to read it again. */
export interface OpenPassProps {
  screen: PassScreenProps;
  row: GatePassRegisterRow;
  /** Counts the reads, for what is read together with the pass. */
  round: number;
  readAgain: () => void;
}

interface PassFrameProps {
  screen: PassScreenProps;
  /** The supplier or the customer, once the pass was read. */
  party?: string;
  dock?: ReactNode;
  children: ReactNode;
}

/** The page that every state of a pass is drawn in. */
export function PassFrame({ screen, party, dock, children }: PassFrameProps) {
  const { route, device, connection, back } = screen;
  const { t } = useMobileUi();
  const time = useMinuteClock();
  return (
    <FloorFrame
      titleKey={titleKeys[route.direction]}
      titleValues={{ number: route.number }}
      subtitleKey={party === undefined ? undefined : 'floor.gate.check.party'}
      subtitleValues={party === undefined ? undefined : { party }}
      placeText={t('floor.frame.status', { time, unit: device.deviceUnitCode })}
      connection={connection}
      leading={{ kind: 'back', onPress: back }}
      dock={dock}
    >
      {children}
    </FloorFrame>
  );
}

interface PassPageProps extends Omit<OpenPassProps, 'readAgain'>, Pick<PassFrameProps, 'dock'> {
  /** What the last scan or send told the guard. */
  notice: Notice | undefined;
  /** What the guard does with the pass. It shows, with the dock, under the first view only. */
  children: ReactNode;
}

/** A pass with its state and the mockup's three views. */
export function PassPage({ screen, row, round, dock, notice, children }: PassPageProps) {
  const [view, setView] = useState<View>('checks');
  const sheet = usePassSheet(screen.route, round);
  const context = useRead(AUTH_CONTEXT_PATH, round, workingContextSchema);
  const timeZone = context.kind === 'ready' ? context.value.timeZone : undefined;
  return (
    <PassFrame screen={screen} party={row.partyName} dock={view === 'checks' ? dock : undefined}>
      <StatusTag {...passTag(row, new Date(), timeZone)} />
      {notice !== undefined && <NoticeCard notice={notice} />}
      <TabRow
        tabs={views.map((key) => ({ key, labelKey: viewLabels[key] }))}
        selectedKey={view}
        onSelect={setView}
      />
      {view === 'checks' && (
        <>
          <FactsCard row={row} packed={sheet.kind === 'ready' ? sheet.value : undefined} />
          {children}
        </>
      )}
      {view === 'packingList' && <PackingListCard sheet={sheet} />}
      {view === 'history' && <HistoryCard row={row} timeZone={timeZone} />}
    </PassFrame>
  );
}
