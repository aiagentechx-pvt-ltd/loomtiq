import { useRef, useState } from 'react';
import type { MovementListQuery, StockLine } from '@loomtiq/contracts';
import { InlineAlert, PlainDateField, Select, Stack } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { FindStockField } from './find-stock-field';
import type { HandlingUnitApi } from './http-handling-unit-api';
import type { InventoryCommandApi } from './http-inventory-command-api';
import type { InventoryReadApi } from './inventory-read-api';
import { NewMovementMenu } from './new-movement-menu';
import { ReturnFromProductionDialog } from './return-from-production-dialog';
import type { ChosenStock } from './stock-change-commands';
import { MoveStockDialog } from './move-stock-dialog';
import { ChangeNotices } from './stock-changes';
import { moveOffer, waitsForQuality } from './stock-line-offers';
import { useMovementTypeWords, movementTypeWordKeys } from './use-movement-type-words';
import type { PlaceFinder } from './use-place-search';
import { useStockChange } from './use-stock-change';

/** The type and business date the list is showing. One date sets `from` and `to`. */
export type MovementListFilter = Pick<MovementListQuery, 'movementType' | 'from' | 'to'>;

export interface MovementListActions {
  commands: Pick<InventoryCommandApi, 'transfer' | 'changeStatus' | 'returnFromProduction'>;
  unitCommands: Pick<
    HandlingUnitApi,
    'transferUnits' | 'changeUnitStatus' | 'returnUnitsFromProduction'
  >;
  findPlaces: PlaceFinder;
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

function MovementNotices({
  returnedName,
  blockedReason,
  onDismissReturn,
  onDismissBlocked,
}: {
  returnedName: string | null;
  blockedReason: string | null;
  onDismissReturn: () => void;
  onDismissBlocked: () => void;
}) {
  const t = useMessages();
  return (
    <>
      {blockedReason === null ? null : (
        <InlineAlert tone="warning" title={blockedReason} onDismiss={onDismissBlocked} />
      )}
      {returnedName === null ? null : (
        <InlineAlert
          tone="success"
          title={t('inventory.movementList.returnDone', { name: returnedName })}
          onDismiss={onDismissReturn}
        />
      )}
    </>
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

function MovementActionDialogs({
  actions,
  changer,
  returning,
  onCloseReturn,
  onReturned,
}: {
  actions: MovementListActions;
  changer: ReturnType<typeof useStockChange>;
  returning: ChosenStock | null;
  onCloseReturn: () => void;
  onReturned: (name: string) => void;
}) {
  return (
    <>
      {changer.opened === null ? (
        <ChangeNotices changer={changer} />
      ) : (
        <MoveStockDialog
          changer={changer}
          stock={changer.opened.stock}
          findPlaces={actions.findPlaces}
        />
      )}
      {returning === null ? null : (
        <ReturnFromProductionDialog
          stock={returning}
          commands={actions.commands}
          unitCommands={actions.unitCommands}
          findPlaces={actions.findPlaces}
          onClose={onCloseReturn}
          onReturned={onReturned}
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

function useMovementStart(
  api: InventoryReadApi,
  actions: MovementListActions,
  onPosted: () => void,
) {
  const t = useMessages();
  const [finding, setFinding] = useState<'transfer' | 'return' | null>(null);
  const [returning, setReturning] = useState<ChosenStock | null>(null);
  const [returnedName, setReturnedName] = useState<string | null>(null);
  const [blockedReason, setBlockedReason] = useState<string | null>(null);
  const beginChoice = useLatestChoice();
  const changer = useMovementChanger(actions, onPosted);

  function startFinding(next: 'transfer' | 'return') {
    beginChoice();
    setBlockedReason(null);
    setFinding(next);
  }

  function startReturn(stock: ChosenStock) {
    if (waitsForQuality(stock)) setBlockedReason(t('inventory.movementList.return.reason.quality'));
    else setReturning(stock);
  }

  function startMove(stock: ChosenStock) {
    const offer = moveOffer(stock, {
      canMove: actions.canTransfer,
      canChangeStatus: false,
      isUnanswered: changer.unanswered !== null,
      onOpen: (action, chosen) => changer.open(action, chosen),
    });
    if ('onPress' in offer) offer.onPress();
    else setBlockedReason(t(offer.offReasonKey));
  }

  async function chooseLine(line: StockLine) {
    const isLatest = beginChoice();
    setBlockedReason(null);
    const stock = await chosenStockOf(api, line).catch(() => null);
    if (!isLatest()) return;
    if (stock === null) {
      setBlockedReason(t('inventory.movementList.findFailed'));
      return;
    }
    if (finding === 'return') startReturn(stock);
    else startMove(stock);
    setFinding(null);
  }

  return {
    finding,
    returning,
    returnedName,
    blockedReason,
    changer,
    startFinding,
    dismissBlocked: () => setBlockedReason(null),
    setReturning,
    setReturnedName,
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
      onPosted={onPosted}
    />
  );
}

function MovementActionsView({
  api,
  actions,
  filter,
  start,
  onFilter,
  onPosted,
}: {
  api: InventoryReadApi;
  actions: MovementListActions;
  filter: MovementListFilter;
  start: ReturnType<typeof useMovementStart>;
  onFilter: (filter: MovementListFilter) => void;
  onPosted: () => void;
}) {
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
        actions={actions}
        changer={start.changer}
        returning={start.returning}
        onCloseReturn={() => start.setReturning(null)}
        onReturned={(name) => {
          start.setReturning(null);
          start.setReturnedName(name);
          onPosted();
        }}
      />
      <MovementNotices
        returnedName={start.returnedName}
        blockedReason={start.blockedReason}
        onDismissReturn={() => start.setReturnedName(null)}
        onDismissBlocked={start.dismissBlocked}
      />
    </Stack>
  );
}
