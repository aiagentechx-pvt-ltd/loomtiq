import { useEffect, useState } from 'react';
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
  DataText,
  EyebrowHeading,
  FieldButton,
  FieldCard,
  HistoryRow,
  LabelValueGrid,
  MessageText,
  SplitRow,
  type LabelValue,
} from '@loomtiq/mobile-ui';
import { useFieldApi } from '../api/field-api-context';
import { quantityText } from './quantity-text';
import { StockStatusTag } from './stock-status-tag';
import { itemText, sharedLine, unitStatus } from './unit-lines';

/** The history shows the last three movements of the unit's stock. */
const HISTORY_ROWS = 3;
const NO_VALUE = '—';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** `20 Nov 2026` from a plain business date; the text is cut, never turned into an instant (rule 4). */
function branchDateText(businessDate: string): string {
  const [year, month, day] = businessDate.split('-');
  const monthName = MONTHS[Number(month) - 1];
  return monthName === undefined ? businessDate : `${Number(day)} ${monthName} ${year}`;
}

function attributeCells(attributes: readonly StockAttribute[]): LabelValue[] {
  return attributes.map((attribute) => ({
    labelText: attribute.code,
    text: attribute.unit === undefined ? attribute.value : `${attribute.value} ${attribute.unit}`,
  }));
}

/** One line of a unit that holds different things: the item, its lot and how much of it. */
function lineText(line: StockLine): string {
  const lot = line.lot === null ? [] : [line.lot.code];
  return [itemText(line.item, line.variant), ...lot, quantityText(line.onHand)].join(' · ');
}

/** The mockup's grid: the lot and its attributes, the unit's attributes, the place, and the score that is off. */
function unitCells(view: HandlingUnitView, shared: StockLine | undefined): LabelValue[] {
  const lotCells: LabelValue[] =
    shared === undefined
      ? []
      : [
          { labelKey: 'floor.lookup.lot', text: shared.lot?.code ?? NO_VALUE },
          ...attributeCells(shared.lot?.attributes ?? []),
        ];
  const scoreCells: LabelValue[] =
    view.contents.length === 0 ? [] : [{ labelKey: 'floor.lookup.inspection', text: NO_VALUE }];
  return [
    ...lotCells,
    ...attributeCells(view.attributes),
    { labelKey: 'floor.lookup.place', text: view.location?.code ?? NO_VALUE },
    ...scoreCells,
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

function HistoryRows({ stockKeyId }: { stockKeyId: string }) {
  const history = useHistory(stockKeyId);
  if (history.kind === 'loading') return <MessageText messageKey="floor.lookup.loading" />;
  if (history.kind === 'off')
    return <MessageText messageKey={history.reasonKey} variant="support" />;
  if (history.rows.length === 0) return <MessageText messageKey="floor.lookup.historyEmpty" />;
  return (
    <>
      {history.rows.map((row) => (
        <HistoryRow
          key={row.movementId}
          text={`${row.movementType} · ${row.sourceDocument?.code ?? row.to.code}`}
          dateText={branchDateText(row.businessDate)}
        />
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

/** "Move to bin" on a unit's card: what a press opens, or why it is off. */
export interface MoveAction {
  onPress: () => void;
  offReasonKey: MessageKey | undefined;
}

/** The four actions as the mockup has them; those not built yet are turned off with their reason. */
function ActionButtons({ move }: { move: MoveAction }) {
  return (
    <>
      <ButtonRow>
        <FieldButton labelKey="floor.lookup.moveToBin" tone="primary" {...move} />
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

/** The item of a unit whose lines agree, or each line of a unit whose lines differ. */
function StockSummary({
  contents,
  shared,
}: {
  contents: readonly StockLine[];
  shared: StockLine | undefined;
}) {
  if (shared !== undefined) return <DataText text={itemText(shared.item, shared.variant)} />;
  return (
    <>
      {contents.map((line) => (
        <DataText key={line.stockKeyId} text={lineText(line)} />
      ))}
    </>
  );
}

/** What a scanned handling unit shows as in MOB-Lookup: the card, the actions and the history. */
export function UnitCard({ view, move }: { view: HandlingUnitView; move: MoveAction }) {
  const { contents, children } = view;
  const shared = sharedLine(contents);
  const status = unitStatus(contents);
  const empty = contents.length === 0 && children.length === 0;
  return (
    <>
      <FieldCard>
        <SplitRow
          left={<BigReadout text={view.code} />}
          right={contents.length === 0 ? null : <StockStatusTag status={status} />}
        />
        <StockSummary contents={contents} shared={shared} />
        {children.length > 0 && (
          <MessageText messageKey="floor.lookup.holdsUnits" values={{ count: children.length }} />
        )}
        {empty && <MessageText messageKey="floor.lookup.empty" />}
        <LabelValueGrid items={unitCells(view, shared)} />
        {contents.length > 0 && (
          <MessageText messageKey="floor.lookup.off.inspection" variant="support" />
        )}
      </FieldCard>
      <ActionButtons move={move} />
      <HistoryCard contents={contents} />
    </>
  );
}
