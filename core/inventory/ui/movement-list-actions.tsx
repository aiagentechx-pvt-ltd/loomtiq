import { useRef, useState } from 'react';
import type { MovementListQuery, StockLine } from '@loomtiq/contracts';
import { InlineAlert, PlainDateField, Select, Stack } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { FindStockField } from './find-stock-field';
import type { HandlingUnitApi } from './http-handling-unit-api';
import type { InventoryCommandApi } from './http-inventory-command-api';
import type { InventoryReadApi } from './inventory-read-api';
import { NewMovementMenu } from './new-movement-menu';
import { ReturnFromProductionDialog } from './return-from-production-dialog';
import { ReturnNotices } from './return-notices';
import type { ChosenStock } from './stock-change-commands';
import { MoveStockDialog } from './move-stock-dialog';
import { ChangeNotices } from './stock-changes';
import { moveOffer, waitsForQuality } from './stock-line-offers';
import { useMovementTypeWords, movementTypeWordKeys } from './use-movement-type-words';
import { useMoveWarning, type MoveWarningRead } from './use-move-warning';
import type { PlaceFinder } from './use-place-search';
import { useReturnFromProduction, type Returner } from './use-return-from-production';
import { useStockChange, type StockChanger } from './use-stock-change';

/** The type and business date the list is showing. One date sets `from` and `to`. */
export type MovementListFilter = Pick<MovementListQuery, 'movementType' | 'from' | 'to'>;

export interface MovementListActions {
  commands: Pick<InventoryCommandApi, 'transfer' | 'changeStatus' | 'returnFromProduction'>;
  unitCommands: Pick<
    HandlingUnitApi,
    'transferUnits' | 'changeUnitStatus' | 'returnUnitsFromProduction'
  >;
  findPlaces: PlaceFinder;
  /** The places that take a return from production. */
  findReturnPlaces: PlaceFinder;
  /** The warning before a transfer. Without it the move dialog shows none. */
  moveWarning?: MoveWarningRead;
  canTransfer: boolean;
  canReturn: boolean;
  onOpenCounts: () => void;
  onFilterChange: (filter: MovementListFilter) => void;
}

async function chosenStockOf(api: InventoryReadApi, line: StockLine): Promise<ChosenStock | null> {
  if (line.handlingUnit === null) return { line, unit: null };
  const unit = await api.handlingUnit(line.handlingUnit.id);
  return unit === null ? null : { line, unit };
}

function filterOf(movementType: string, businessDate: string): MovementListFilter {
  return {
    ...(movementType === '' ? {} : { movementType }),
    ...(businessDate === '' ? {} : { from: businessDate, to: businessDate }),
  };
}

function MovementFilters({
  movementType,
  businessDate,
  onTypeChange,
  onDateChange,
}: {
  movementType: string;
  businessDate: string;
  onTypeChange: (movementType: string) => void;
  onDateChange: (businessDate: string) => void;
}) {
  const t = useMessages();
  const movementTypeWords = useMovementTypeWords();
  const options = [
    { value: '', label: t('inventory.movementList.filter.allTypes') },
    ...[...movementTypeWordKeys.keys()].map((value) => ({
      value,
      label: movementTypeWords(value),
    })),
  ];
  return (
    <div className="lq-filter-row">
      <div>
        <label htmlFor="movement-list-type">{t('inventory.movementList.filter.type')}</label>
        <Select
          id="movement-list-type"
          aria-label={t('inventory.movementList.filter.type')}
          value={movementType}
          options={options}
          onChange={onTypeChange}
        />
      </div>
      <PlainDateField
        labelKey="inventory.movementList.filter.date"
        name="movement-date"
        optional
        value={businessDate}
        onChange={(next) => onDateChange(next ?? '')}
      />
    </div>
  );
}

function FoundStock({
  api,
  finding,
  onChoose,
}: {
  api: InventoryReadApi;
  finding: 'transfer' | 'return' | null;
  onChoose: (line: StockLine) => Promise<void>;
}) {
  if (finding === null) return null;
  return (
    <FindStockField
      api={api}
      keepLine={finding === 'return' ? (line) => line.location.type === 'production' : undefined}
      onChoose={(line) => void onChoose(line)}
    />
  );
}

/** The open dialog, or what the last transfer and the last return left to say. */
function MovementActionDialogs({
  changer,
  returner,
  findPlaces,
  findReturnPlaces,
  moveWarning,
}: {
  changer: StockChanger;
  returner: Returner;
  findPlaces: PlaceFinder;
  findReturnPlaces: PlaceFinder;
  moveWarning: MoveWarningRead | undefined;
}) {
  const { warning, ready } = useMoveWarning(moveWarning, changer);
  return (
    <>
      {changer.opened === null ? (
        <ChangeNotices changer={changer} />
      ) : (
        <MoveStockDialog
          changer={changer}
          stock={changer.opened.stock}
          findPlaces={findPlaces}
          warning={warning}
          warningReady={ready}
        />
      )}
      {returner.opened === null ? (
        <ReturnNotices returner={returner} />
      ) : (
        <ReturnFromProductionDialog
          returner={returner}
          stock={returner.opened}
          findPlaces={findReturnPlaces}
        />
      )}
    </>
  );
}

/** Begins a choice and returns whether it is still the last one, so an earlier slow read is ignored. */
function useLatestChoice(): () => () => boolean {
  const latest = useRef(0);
  return () => {
    latest.current += 1;
    const choice = latest.current;
    return () => choice === latest.current;
  };
}

function useMovementChanger(actions: MovementListActions, onPosted: () => void) {
  return useStockChange({
    apis: { commands: actions.commands, unitCommands: actions.unitCommands },
    onChanged: () => onPosted(),
    onRefused: () => onPosted(),
  });
}

/** Why nothing starts while a transfer or a return has no answer. */
const unansweredReason: MessageKey = 'inventory.detail.unanswered';

function useMovementStart(
  api: InventoryReadApi,
  actions: MovementListActions,
  onPosted: () => void,
) {
  const [finding, setFinding] = useState<'transfer' | 'return' | null>(null);
  const [blockedReason, setBlockedReason] = useState<MessageKey | null>(null);
  const beginChoice = useLatestChoice();
  const changer = useMovementChanger(actions, onPosted);
  const returner = useReturnFromProduction({ apis: actions, onReturned: onPosted });
  // A move and a return can be of the same stock: one without an answer is settled before the next.
  const isUnanswered = changer.unanswered !== null || returner.unanswered !== null;

  function startFinding(next: 'transfer' | 'return') {
    beginChoice();
    setBlockedReason(null);
    setFinding(next);
  }

  function startReturn(stock: ChosenStock) {
    if (isUnanswered) setBlockedReason(unansweredReason);
    else if (waitsForQuality(stock))
      setBlockedReason('inventory.movementList.return.reason.quality');
    else returner.open(stock);
  }

  function startMove(stock: ChosenStock) {
    const offer = moveOffer(stock, {
      canMove: actions.canTransfer,
      canChangeStatus: false,
      isUnanswered,
      onOpen: (action, chosen) => changer.open(action, chosen),
    });
    if ('onPress' in offer) offer.onPress();
    else setBlockedReason(offer.offReasonKey);
  }

  async function chooseLine(line: StockLine) {
    const isLatest = beginChoice();
    setBlockedReason(null);
    const stock = await chosenStockOf(api, line).catch(() => null);
    if (!isLatest()) return;
    if (stock === null) {
      setBlockedReason('inventory.movementList.findFailed');
      return;
    }
    if (finding === 'return') startReturn(stock);
    else startMove(stock);
    setFinding(null);
  }

  return {
    finding,
    // Once the last change is settled, its warning no longer holds.
    blockedReason: blockedReason === unansweredReason && !isUnanswered ? null : blockedReason,
    changer,
    returner,
    startFinding,
    dismissBlocked: () => setBlockedReason(null),
    chooseLine,
  };
}

/** Starts a transfer or a return, filters the list, and opens the counts. */
export function MovementListActionsPanel({
  api,
  actions,
  filter,
  onFilter,
  onPosted,
}: {
  api: InventoryReadApi;
  actions: MovementListActions;
  filter: MovementListFilter;
  onFilter: (filter: MovementListFilter) => void;
  onPosted: () => void;
}) {
  const start = useMovementStart(api, actions, onPosted);
  return (
    <MovementActionsView
      api={api}
      actions={actions}
      filter={filter}
      start={start}
      onFilter={onFilter}
    />
  );
}

function MovementActionsView({
  api,
  actions,
  filter,
  start,
  onFilter,
}: {
  api: InventoryReadApi;
  actions: MovementListActions;
  filter: MovementListFilter;
  start: ReturnType<typeof useMovementStart>;
  onFilter: (filter: MovementListFilter) => void;
}) {
  const t = useMessages();
  const movementType = filter.movementType ?? '';
  const businessDate = filter.from ?? '';

  function changeFilter(nextType: string, nextDate: string) {
    const next = filterOf(nextType, nextDate);
    onFilter(next);
    actions.onFilterChange(next);
  }

  return (
    <Stack gap="small">
      <NewMovementMenu
        canTransfer={actions.canTransfer}
        canReturn={actions.canReturn}
        onBinTransfer={() => start.startFinding('transfer')}
        onReturn={() => start.startFinding('return')}
        onCycleCount={actions.onOpenCounts}
      />
      <MovementFilters
        movementType={movementType}
        businessDate={businessDate}
        onTypeChange={(next) => changeFilter(next, businessDate)}
        onDateChange={(next) => changeFilter(movementType, next)}
      />
      <FoundStock api={api} finding={start.finding} onChoose={start.chooseLine} />
      <MovementActionDialogs
        changer={start.changer}
        returner={start.returner}
        findPlaces={actions.findPlaces}
        findReturnPlaces={actions.findReturnPlaces}
        moveWarning={actions.moveWarning}
      />
      {start.blockedReason === null ? null : (
        <InlineAlert
          tone="warning"
          title={t(start.blockedReason)}
          onDismiss={start.dismissBlocked}
        />
      )}
    </Stack>
  );
}
