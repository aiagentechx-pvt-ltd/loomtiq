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
  useMobileUi,
  type LabelValue,
} from '@loomtiq/mobile-ui';
import { useFieldApi } from '../api/field-api-context';
import { lastResultCells, lastResultProblem, type LastResultRead } from './last-result';
import { amountWithUnit, quantityText } from './quantity-text';
import { StockStatusTag } from './stock-status-tag';
import { allStockOf, itemText, sharedLine, unitStatus } from './unit-lines';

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
    text:
      attribute.unit === undefined
        ? attribute.value
        : amountWithUnit(attribute.value, attribute.unit),
  }));
}

/** One line of a unit that holds different things: the item, its lot and how much of it. */
function lineText(line: StockLine): string {
  const lot = line.lot === null ? [] : [line.lot.code];
  return [itemText(line.item, line.variant), ...lot, quantityText(line.onHand)].join(' · ');
}

/** The mockup's grid: the lot and its attributes, the unit's attributes, and the place. */
function unitCells(view: HandlingUnitView, shared: StockLine | undefined): LabelValue[] {
  const lotCells: LabelValue[] =
    shared === undefined
      ? []
      : [
          { labelKey: 'floor.lookup.lot', text: shared.lot?.code ?? NO_VALUE },
          ...attributeCells(shared.lot?.attributes ?? []),
        ];
  return [
    ...lotCells,
    ...attributeCells(view.attributes),
    { labelKey: 'floor.lookup.place', text: view.location?.code ?? NO_VALUE },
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

/** An action on a unit's card: what a press opens, or why it is off. */
interface UnitAction {
  onPress: () => void;
  offReasonKey: MessageKey | undefined;
}

/** "Move to bin" and "Put on hold". */
export interface UnitActions {
  move: UnitAction;
  hold: UnitAction;
}

/** The four actions as the mockup has them; those not built yet are turned off with their reason. */
function ActionButtons({ move, hold }: UnitActions) {
  return (
    <>
      <ButtonRow>
        <FieldButton labelKey="floor.lookup.moveToBin" tone="primary" {...move} />
        <FieldButton labelKey="floor.lookup.putOnHold" {...hold} />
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

interface UnitCardProps {
  view: HandlingUnitView;
  actions: UnitActions;
  /** Why a person put stock of the unit on hold; left out when nobody did. */
  heldFor: string | undefined;
  lastResult: LastResultRead;
}

/** What a scanned handling unit shows as in MOB-Lookup: the card, the actions and the history. */
export function UnitCard({ view, actions, heldFor, lastResult }: UnitCardProps) {
  const { t } = useMobileUi();
  const { contents, children } = view;
  const stock = allStockOf(view);
  const shared = sharedLine(contents);
  // Only stock is inspected: a unit that holds nothing itself has no result.
  const holdsStock = contents.length > 0;
  const scoreCells = holdsStock ? lastResultCells(lastResult, t) : [];
  const problemKey = holdsStock ? lastResultProblem(lastResult) : undefined;
  const empty = contents.length === 0 && children.length === 0;
  return (
    <>
      <FieldCard>
        <SplitRow
          left={<BigReadout text={view.code} />}
          right={stock.length === 0 ? null : <StockStatusTag status={unitStatus(stock)} />}
        />
        <StockSummary contents={contents} shared={shared} />
        {children.length > 0 && (
          <MessageText messageKey="floor.lookup.holdsUnits" values={{ count: children.length }} />
        )}
        {empty && <MessageText messageKey="floor.lookup.empty" />}
        {heldFor !== undefined && (
          <LabelValueGrid items={[{ labelKey: 'floor.lookup.hold.heldFor', text: heldFor }]} />
        )}
        <LabelValueGrid items={[...unitCells(view, shared), ...scoreCells]} />
        {problemKey !== undefined && <MessageText messageKey={problemKey} variant="support" />}
      </FieldCard>
      <ActionButtons {...actions} />
      <HistoryCard contents={contents} />
    </>
  );
}
