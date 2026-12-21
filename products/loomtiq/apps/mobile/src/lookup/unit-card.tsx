import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import {
  inventoryReadPaths,
  ledgerPageSchema,
  type HandlingUnitView,
  type LedgerRow,
  type StockAttribute,
  type StockLine,
} from '@loomtiq/contracts';
import type { MessageKey } from '@loomtiq/i18n';
import { FieldApiError, FieldApiErrorKind } from '@loomtiq/mobile-kit';
import {
  BigReadout,
  ButtonRow,
  EyebrowHeading,
  FieldButton,
  FieldCard,
  LabelValueGrid,
  MessageText,
  StatusTag,
  useMobileUi,
  type LabelValue,
  type StatusTagTone,
} from '@loomtiq/mobile-ui';
import { useFieldApi } from '../api/field-api-context';

/** The history shows the last three movements of the unit's stock. */
const HISTORY_ROWS = 3;
const NO_VALUE = '—';
const ROW_GAP = 8;
const TEXT_SIZE = 15;
const SMALL_TEXT_SIZE = 12;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const STATUS_TONES: Record<StockLine['status'], StatusTagTone> = {
  available: 'teal',
  quality_hold: 'amber',
  blocked: 'rose',
  damaged: 'rose',
};

/** `20 Nov 2026` from a plain business date; the text is cut, never turned into an instant (rule 4). */
function branchDateText(businessDate: string): string {
  const [year, month, day] = businessDate.split('-');
  const monthName = MONTHS[Number(month) - 1];
  return monthName === undefined ? businessDate : `${Number(day)} ${monthName} ${year}`;
}

/** The first status that stops stock being used, or available when nothing does. */
function unitStatus(contents: readonly StockLine[]): StockLine['status'] {
  return contents.find((line) => line.status !== 'available')?.status ?? 'available';
}

function attributeCells(attributes: readonly StockAttribute[]): LabelValue[] {
  return attributes.map((attribute) => ({
    labelKey: 'floor.lookup.attribute',
    text: `${attribute.code} ${attribute.value}${attribute.unit === undefined ? '' : ` ${attribute.unit}`}`,
  }));
}

function itemText({ item, variant }: StockLine): string {
  const itemName = `${item.code} ${item.name}`;
  return variant === null ? itemName : `${itemName} · ${variant.label}`;
}

/** The mockup's grid: the lot, the lot's and the unit's attributes, the place, and the score that is off. */
function unitCells(view: HandlingUnitView, line: StockLine): LabelValue[] {
  return [
    { labelKey: 'floor.lookup.lot', text: line.lot?.code ?? NO_VALUE },
    ...attributeCells(line.lot?.attributes ?? []),
    ...attributeCells(view.attributes),
    { labelKey: 'floor.lookup.place', text: view.location?.code ?? NO_VALUE },
    { labelKey: 'floor.lookup.inspection', text: NO_VALUE },
  ];
}

type History =
  | { kind: 'loading' }
  | { kind: 'rows'; rows: readonly LedgerRow[] }
  | { kind: 'off'; reasonKey: MessageKey };

function historyOffReason(error: unknown): MessageKey {
  const forbidden = error instanceof FieldApiError && error.kind === FieldApiErrorKind.forbidden;
  return forbidden ? 'floor.lookup.off.historyForbidden' : 'floor.lookup.historyFailed';
}

/** The last movements of one stock key; a refusal or a failure turns the history off with its reason. */
function useHistory(stockKeyId: string): History {
  const api = useFieldApi();
  const [history, setHistory] = useState<History>({ kind: 'loading' });
  useEffect(() => {
    let current = true;
    const path = `${inventoryReadPaths.ledger}?stockKeyId=${stockKeyId}&pageSize=${HISTORY_ROWS}`;
    setHistory({ kind: 'loading' });
    api.read(path, ledgerPageSchema).then(
      (page) => {
        if (current) setHistory({ kind: 'rows', rows: page.rows });
      },
      (error: unknown) => {
        if (current) setHistory({ kind: 'off', reasonKey: historyOffReason(error) });
      },
    );
    return () => {
      current = false;
    };
  }, [api, stockKeyId]);
  return history;
}

/** A value from the data, drawn in the chosen language's font. */
function DataText({ text, small = false }: { text: string; small?: boolean }) {
  const { colours, fontFamily } = useMobileUi();
  return (
    <Text
      style={{
        fontSize: small ? SMALL_TEXT_SIZE : TEXT_SIZE,
        fontFamily: fontFamily('400'),
        color: small ? colours.secondary : colours.text,
      }}
    >
      {text}
    </Text>
  );
}

function HistoryRow({ row }: { row: LedgerRow }) {
  return (
    <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: ROW_GAP }}>
      <DataText text={`${row.movementType} · ${row.to.code}`} />
      <DataText text={branchDateText(row.businessDate)} small />
    </View>
  );
}

function HistoryRows({ stockKeyId }: { stockKeyId: string }) {
  const history = useHistory(stockKeyId);
  if (history.kind === 'loading') return <MessageText messageKey="floor.lookup.loading" />;
  if (history.kind === 'off')
    return <MessageText messageKey={history.reasonKey} variant="support" />;
  if (history.rows.length === 0) return <MessageText messageKey="floor.lookup.historyEmpty" />;
  return (
    <>
      {history.rows.map((row) => (
        <HistoryRow key={row.movementId} row={row} />
      ))}
    </>
  );
}

/** The history of the unit's stock; with none or several stock keys it is turned off with its reason. */
function HistoryCard({ contents }: { contents: readonly StockLine[] }) {
  const [only, ...others] = contents;
  return (
    <FieldCard>
      <EyebrowHeading messageKey="floor.lookup.history" />
      {only !== undefined && others.length === 0 ? (
        <HistoryRows stockKeyId={only.stockKeyId} />
      ) : (
        <MessageText messageKey="floor.lookup.off.historyKeys" variant="support" />
      )}
    </FieldCard>
  );
}

/** The four actions are drawn as the mockup has them, each turned off with its reason. */
function ActionButtons() {
  return (
    <>
      <ButtonRow>
        <FieldButton
          labelKey="floor.lookup.moveToBin"
          tone="primary"
          offReasonKey="floor.lookup.off.moveToBin"
        />
        <FieldButton labelKey="floor.lookup.putOnHold" offReasonKey="floor.lookup.off.putOnHold" />
      </ButtonRow>
      <ButtonRow>
        <FieldButton
          labelKey="floor.lookup.printLabel"
          offReasonKey="floor.lookup.off.printLabel"
        />
        <FieldButton
          labelKey="floor.lookup.reportIssue"
          offReasonKey="floor.lookup.off.reportIssue"
        />
      </ButtonRow>
    </>
  );
}

/** What a scanned handling unit shows as in MOB-Lookup: the card, the actions and the history. */
export function UnitCard({ view }: { view: HandlingUnitView }) {
  const [line] = view.contents;
  const status = unitStatus(view.contents);
  return (
    <>
      <FieldCard>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', gap: ROW_GAP }}>
          <BigReadout text={view.code} />
          {line === undefined ? null : (
            <StatusTag tone={STATUS_TONES[status]} labelKey={`floor.lookup.status.${status}`} />
          )}
        </View>
        {line === undefined ? (
          <MessageText messageKey="floor.lookup.empty" />
        ) : (
          <>
            <DataText text={itemText(line)} />
            <LabelValueGrid items={unitCells(view, line)} />
            <MessageText messageKey="floor.lookup.off.inspection" variant="support" />
          </>
        )}
      </FieldCard>
      <ActionButtons />
      <HistoryCard contents={view.contents} />
    </>
  );
}
