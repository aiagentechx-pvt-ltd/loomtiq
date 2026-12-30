import { useCallback, useState } from 'react';
import { workingContextSchema, type GatePassRegisterRow } from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import {
  FieldButton,
  FieldCard,
  FloorFrame,
  HistoryRow,
  LabelValueGrid,
  MessageText,
  StatusTag,
  TabRow,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import { useMinuteClock } from '../clock/use-minute-clock';
import { useWhenConnectionReturns } from '../connection/use-when-connection-returns';
import { useRead } from '../lookup/use-read';
import type { ScreenProps } from '../navigation/routes';
import { AUTH_CONTEXT_PATH } from '../putaway/putaway-queue';
import { gateFailureKey } from './gate-failure';
import { PackingListCard } from './packing-list-card';
import { branchDateTime, passTag } from './pass-words';
import { usePassRow, usePassSheet, type PassSheet } from './use-pass-details';
import type { GatePassRoute } from './use-pass-scan';

const NO_VALUE = '—';

const directionWords = {
  inbound: {
    titleKey: 'floor.gate.check.title.in',
    documentKey: 'floor.gate.check.expectedReceipt',
  },
  outbound: { titleKey: 'floor.gate.check.title.out', documentKey: 'floor.gate.check.dispatch' },
} as const satisfies Record<
  GatePassRoute['direction'],
  { titleKey: MessageKey; documentKey: MessageKey }
>;

/** Packages of an inbound pass, handling units of an outbound one. */
const packedCount = (packed: PassSheet): number =>
  packed.direction === 'inbound' ? packed.sheet.packageCount : packed.sheet.unitCount;

function FactsCard({ row, packed }: { row: GatePassRegisterRow; packed: PassSheet | undefined }) {
  return (
    <FieldCard>
      <LabelValueGrid
        items={[
          { labelKey: 'floor.gate.check.vehicle', text: row.vehicleRef },
          { labelKey: 'floor.gate.check.driver', text: row.driverName },
          {
            labelKey: directionWords[row.direction].documentKey,
            text: row.document.number ?? NO_VALUE,
          },
          { labelKey: 'floor.gate.check.paper', text: row.paperRef ?? NO_VALUE },
          {
            labelKey: 'floor.gate.check.packages',
            text: packed === undefined ? NO_VALUE : String(packedCount(packed)),
          },
          { labelKey: 'floor.gate.check.seal', text: row.sealRef ?? NO_VALUE },
        ]}
      />
    </FieldCard>
  );
}

interface PassPartProps {
  row: GatePassRegisterRow;
  timeZone: string | null | undefined;
}

function HistoryCard({ row, timeZone }: PassPartProps) {
  const { t } = useMobileUi();
  const events = [
    { labelKey: 'floor.gate.check.issuedAt', at: row.issuedAt },
    { labelKey: 'floor.gate.check.gateInAt', at: row.gateInAt },
    { labelKey: 'floor.gate.check.gateOutAt', at: row.gateOutAt },
  ] as const;
  return (
    <FieldCard labelKey="floor.gate.check.history">
      {events.map(({ labelKey, at }) =>
        at === null ? null : (
          <HistoryRow key={labelKey} text={t(labelKey)} dateText={branchDateTime(at, timeZone)} />
        ),
      )}
    </FieldCard>
  );
}

const views = ['checks', 'packingList', 'history'] as const;
type View = (typeof views)[number];
const viewLabels = {
  checks: 'floor.gate.check.checks',
  packingList: 'floor.gate.check.packingList',
  history: 'floor.gate.check.history',
} as const satisfies Record<View, MessageKey>;

function PassViews({
  route,
  row,
  timeZone,
  round,
}: PassPartProps & { route: GatePassRoute; round: number }) {
  const [view, setView] = useState<View>('checks');
  const sheet = usePassSheet(route, round);
  return (
    <>
      <TabRow
        tabs={views.map((key) => ({ key, labelKey: viewLabels[key] }))}
        selectedKey={view}
        onSelect={setView}
      />
      {view === 'checks' && (
        <FactsCard row={row} packed={sheet.kind === 'ready' ? sheet.value : undefined} />
      )}
      {view === 'packingList' && <PackingListCard sheet={sheet} />}
      {view === 'history' && <HistoryCard row={row} timeZone={timeZone} />}
    </>
  );
}

function PassContent({
  route,
  connection,
}: { route: GatePassRoute } & Pick<ScreenProps, 'connection'>) {
  const [round, setRound] = useState(0);
  const readAgain = useCallback(() => setRound((before) => before + 1), []);
  useWhenConnectionReturns(connection, readAgain);
  const pass = usePassRow(route, round);
  const context = useRead(AUTH_CONTEXT_PATH, round, workingContextSchema);
  const timeZone = context.kind === 'ready' ? context.value.timeZone : undefined;
  if (pass.kind === 'loading') return <MessageText messageKey="floor.gate.list.loading" />;
  if (pass.kind === 'failed' || pass.value === undefined) {
    return (
      <FieldCard tone="error">
        <MessageText
          messageKey={
            pass.kind === 'failed'
              ? gateFailureKey(pass.error, 'floor.gate.list.forbidden')
              : 'floor.gate.check.gone'
          }
        />
        <FieldButton labelKey="floor.receive.tryAgain" onPress={readAgain} />
      </FieldCard>
    );
  }
  return (
    <>
      <StatusTag {...passTag(pass.value, new Date(), timeZone)} />
      <PassViews route={route} row={pass.value} timeZone={timeZone} round={round} />
    </>
  );
}

/** One gate pass, laid out as MOB-GatePass: what stands on it, what it carries and what happened. */
export function PassCheckScreen({ route, device, connection, back }: ScreenProps) {
  const { t } = useMobileUi();
  const time = useMinuteClock();
  // The stack draws this screen for its own route only.
  if (route.name !== 'gatePass') return null;
  return (
    <FloorFrame
      titleKey={directionWords[route.direction].titleKey}
      titleValues={{ number: route.number }}
      placeText={t('floor.frame.status', { time, unit: device.deviceUnitCode })}
      connection={connection}
      leading={{ kind: 'back', onPress: back }}
    >
      <PassContent key={route.documentId} route={route} connection={connection} />
    </FloorFrame>
  );
}
