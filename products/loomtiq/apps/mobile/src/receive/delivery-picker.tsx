import { useCallback, useEffect, useRef, useState } from 'react';
import {
  inboundBoardPageSchema,
  inventoryReadLimits,
  purchasingReadPaths,
  type InboundBoardRow,
} from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import { FieldApiError, FieldApiErrorKind, type Reachability } from '@loomtiq/mobile-kit';
import {
  DataText,
  FieldButton,
  FieldCard,
  FloorFrame,
  MessageText,
  PickRow,
  useMobileUi,
} from '@loomtiq/mobile-ui';
import { useFieldApi } from '../api/field-api-context';
import { useMinuteClock } from '../clock/use-minute-clock';
import { isBuilt } from '../navigation/built-routes';
import type { ScreenProps } from '../navigation/routes';

const NO_VALUE = '—';
const UNLOADING_PATH = `${purchasingReadPaths.inboundBoard}?stage=unloading&pageSize=${inventoryReadLimits.pageSizeMax}`;

type Deliveries =
  | { kind: 'loading' }
  | { kind: 'rows'; rows: readonly InboundBoardRow[] }
  | { kind: 'failed'; messageKey: MessageKey };

function failureKey(error: unknown): MessageKey {
  if (!(error instanceof FieldApiError)) return 'floor.receive.failed';
  if (error.kind === FieldApiErrorKind.unreachable) return 'floor.off.needsNetwork';
  if (error.kind === FieldApiErrorKind.forbidden) return 'floor.receive.forbidden';
  return 'floor.receive.failed';
}

/** Every page of the unloading deliveries: the board answers a page at a time until the token is null. */
async function readUnloadingRows(api: ReturnType<typeof useFieldApi>) {
  const rows: InboundBoardRow[] = [];
  let pageToken: string | null = null;
  do {
    const path: string =
      pageToken === null
        ? UNLOADING_PATH
        : `${UNLOADING_PATH}&pageToken=${encodeURIComponent(pageToken)}`;
    const page = await api.read(path, inboundBoardPageSchema);
    rows.push(...page.rows);
    pageToken = page.nextPageToken;
  } while (pageToken !== null);
  return rows;
}

/**
 * The deliveries being unloaded. They are read when the screen opens, when `route` is a new
 * object (a gate.arrivals tap on the open screen), when the person asks again and when the
 * connection returns after a network failure. An answer to an older read is dropped.
 */
function useUnloadingDeliveries({ route, connection }: Pick<ScreenProps, 'route' | 'connection'>) {
  const api = useFieldApi();
  const [deliveries, setDeliveries] = useState<Deliveries>({ kind: 'loading' });
  const [round, setRound] = useState(0);
  const readAgain = useCallback(() => {
    setDeliveries({ kind: 'loading' });
    setRound((earlier) => earlier + 1);
  }, []);

  useEffect(() => {
    let current = true;
    readUnloadingRows(api).then(
      (rows) => {
        if (current) setDeliveries({ kind: 'rows', rows });
      },
      (error: unknown) => {
        if (current) setDeliveries({ kind: 'failed', messageKey: failureKey(error) });
      },
    );
    return () => {
      current = false;
    };
  }, [api, route, round]);

  const lastConnection = useRef<Reachability>(connection);
  useEffect(() => {
    const returned = lastConnection.current !== 'online' && connection === 'online';
    lastConnection.current = connection;
    if (
      returned &&
      deliveries.kind === 'failed' &&
      deliveries.messageKey === 'floor.off.needsNetwork'
    ) {
      readAgain();
    }
  }, [connection, deliveries, readAgain]);

  return { deliveries, readAgain };
}

function titleText(row: InboundBoardRow): string {
  return row.supplierDocumentRef ?? row.goodsReceiptNumber ?? row.expectedReceiptNumber ?? NO_VALUE;
}

function supportText({ vehicleRef, supplier }: InboundBoardRow): string {
  return [vehicleRef, supplier.name].filter((part) => part !== null).join(' · ');
}

/** One delivery: a tap opens its goods receipt; a row that cannot open says why. */
function DeliveryCard({ row, open }: { row: InboundBoardRow; open: ScreenProps['push'] }) {
  const { goodsReceiptId } = row;
  const route =
    goodsReceiptId === null ? undefined : ({ name: 'receiving', goodsReceiptId } as const);
  if (route !== undefined && isBuilt(route.name)) {
    return (
      <FieldCard>
        <PickRow text={titleText(row)} supportText={supportText(row)} onPress={() => open(route)} />
      </FieldCard>
    );
  }
  return (
    <FieldCard>
      <DataText text={titleText(row)} />
      <DataText text={supportText(row)} size="small" />
      <MessageText
        messageKey={route === undefined ? 'floor.receive.off.noReceipt' : 'floor.off.notBuilt'}
        variant="support"
      />
    </FieldCard>
  );
}

interface DeliveryListProps {
  deliveries: Deliveries;
  open: ScreenProps['push'];
  readAgain: () => void;
}

function DeliveryList({ deliveries, open, readAgain }: DeliveryListProps) {
  if (deliveries.kind === 'loading') return <MessageText messageKey="floor.receive.loading" />;
  if (deliveries.kind === 'failed') {
    return (
      <FieldCard tone="error">
        <MessageText messageKey={deliveries.messageKey} />
        <FieldButton labelKey="floor.receive.tryAgain" onPress={readAgain} />
      </FieldCard>
    );
  }
  if (deliveries.rows.length === 0) {
    return (
      <FieldCard>
        <MessageText messageKey="floor.receive.empty" />
        <FieldButton labelKey="floor.receive.refresh" onPress={readAgain} />
      </FieldCard>
    );
  }
  return (
    <>
      {deliveries.rows.map((row) => (
        <DeliveryCard key={row.goodsReceiptId ?? row.expectedReceiptId} row={row} open={open} />
      ))}
      <FieldButton labelKey="floor.receive.refresh" onPress={readAgain} />
    </>
  );
}

/** Receive's first step: the deliveries being unloaded, to pick the goods receipt to work on. */
export function DeliveryPicker({ route, device, connection, push, back }: ScreenProps) {
  const { t } = useMobileUi();
  const time = useMinuteClock();
  const { deliveries, readAgain } = useUnloadingDeliveries({ route, connection });
  return (
    <FloorFrame
      titleKey="floor.receive.chooseDelivery"
      placeText={t('floor.frame.status', { time, unit: device.deviceUnitCode })}
      connection={connection}
      leading={{ kind: 'back', onPress: back }}
    >
      <DeliveryList deliveries={deliveries} open={push} readAgain={readAgain} />
    </FloorFrame>
  );
}
