import { useCallback, useEffect, useState } from 'react';
import type { AllocationHold } from '@loomtiq/contracts';
import {
  Button,
  ConfirmDialog,
  DisabledReason,
  EmptyState,
  ErrorState,
  InlineAlert,
  LoadingState,
  PlanTableCard,
  SectionCard,
  quantityText,
} from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { MaterialRequestApi } from './material-request-api';
import { useReleaseHold } from './use-release-hold';

const HOLDS_PAGE_SIZE = 50;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;

type HoldsState =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; rows: readonly AllocationHold[] };

/** Whole days the hold has stood, counted from the instant it was made. */
function daysHeld(reservedAt: string, now: Date): number {
  const elapsed = now.getTime() - Date.parse(reservedAt);
  return Math.max(0, Math.floor(elapsed / MILLISECONDS_PER_DAY));
}

function itemLot(hold: AllocationHold): string {
  return hold.lot === null ? hold.item.name : `${hold.item.name} · ${hold.lot.code}`;
}

function ReleaseHold({ canRelease, onRelease }: { canRelease: boolean; onRelease: () => void }) {
  const t = useMessages();
  if (canRelease) {
    return <Button onClick={onRelease}>{t('inventory.allocation.holds.release')}</Button>;
  }
  return (
    <DisabledReason reason={t('inventory.allocation.holds.noReleaseRight')}>
      {t('inventory.allocation.holds.release')}
    </DisabledReason>
  );
}

function HoldsTable({
  rows,
  canRelease,
  onRelease,
}: {
  rows: readonly AllocationHold[];
  canRelease: boolean;
  onRelease: (hold: AllocationHold) => void;
}) {
  const t = useMessages();
  const now = new Date();
  return (
    <table className="lq-plan-table" aria-label={t('inventory.allocation.holds.table')}>
      <thead>
        <tr>
          <th scope="col">{t('inventory.allocation.holds.column.hold')}</th>
          <th scope="col">{t('inventory.allocation.holds.column.heldFor')}</th>
          <th scope="col">{t('inventory.allocation.holds.column.itemLot')}</th>
          <th scope="col" className="lq-qty">
            {t('inventory.allocation.holds.column.quantity')}
          </th>
          <th scope="col" className="lq-qty">
            {t('inventory.allocation.holds.column.daysHeld')}
          </th>
          <th scope="col">{t('inventory.allocation.holds.column.heldBy')}</th>
          <th scope="col">{t('inventory.allocation.holds.release')}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((hold) => (
          <tr key={hold.reservationId}>
            <td>{hold.number}</td>
            <td>{hold.number}</td>
            <td>{itemLot(hold)}</td>
            <td className="lq-qty">{quantityText(hold.quantity)}</td>
            <td className="lq-qty">{daysHeld(hold.reservedAt, now)}</td>
            <td>{hold.reservedBy.name}</td>
            <td>
              <ReleaseHold canRelease={canRelease} onRelease={() => onRelease(hold)} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function HoldsBody({
  state,
  canRelease,
  onRetry,
  onRelease,
}: {
  state: HoldsState;
  canRelease: boolean;
  onRetry: () => void;
  onRelease: (hold: AllocationHold) => void;
}) {
  const t = useMessages();
  return (
    <PlanTableCard label={t('inventory.allocation.holds.table')}>
      {state.kind === 'loading' ? <LoadingState /> : null}
      {state.kind === 'failed' ? (
        <ErrorState titleKey="inventory.allocation.holds.error.load" onRetry={onRetry} />
      ) : null}
      {state.kind === 'ready' && state.rows.length === 0 ? (
        <EmptyState kind="nothing-yet" titleKey="inventory.allocation.holds.empty" compact />
      ) : null}
      {state.kind === 'ready' && state.rows.length > 0 ? (
        <HoldsTable rows={state.rows} canRelease={canRelease} onRelease={onRelease} />
      ) : null}
    </PlanTableCard>
  );
}

function ReleaseNotice({
  release,
  releasing,
}: {
  release: ReturnType<typeof useReleaseHold>;
  releasing: AllocationHold | null;
}) {
  const t = useMessages();
  return (
    <>
      {release.failure ? <InlineAlert tone="error" title={release.failure} /> : null}
      {release.held && releasing ? (
        <Button busy={release.isBusy} onClick={() => void release.confirm(releasing.reservationId)}>
          {t('form.held.sendAgain')}
        </Button>
      ) : null}
    </>
  );
}

export interface AllocationHoldsSlotProps {
  api: MaterialRequestApi;
  /** The user holds `inventory.allocation.cancel`. */
  canRelease: boolean;
  /** Runs after a hold is released, so the board can read the stock again. */
  onReleased: () => void;
  /** Changes when the board has allocated, so the holds are read again. */
  reloadKey: number;
}

/**
 * Open holds behind the allocation board. Release asks once, then frees the hold.
 * Ask the holder stays off: messages are not set up.
 */
export function AllocationHoldsSlot({
  api,
  canRelease,
  onReleased,
  reloadKey,
}: AllocationHoldsSlotProps) {
  const t = useMessages();
  const [state, setState] = useState<HoldsState>({ kind: 'loading' });
  const [releasing, setReleasing] = useState<AllocationHold | null>(null);

  const readHolds = useCallback(() => {
    setState({ kind: 'loading' });
    api.holds({ pageSize: HOLDS_PAGE_SIZE }).then(
      (page) => setState({ kind: 'ready', rows: page.rows }),
      () => setState({ kind: 'failed' }),
    );
  }, [api]);

  useEffect(readHolds, [readHolds, reloadKey]);

  const release = useReleaseHold({
    api,
    onReleased: () => {
      setReleasing(null);
      readHolds();
      onReleased();
    },
  });

  return (
    <SectionCard
      title={t('inventory.allocation.holds.title')}
      headerEnd={t('inventory.allocation.holds.caption')}
    >
      <HoldsBody state={state} canRelease={canRelease} onRetry={readHolds} onRelease={setReleasing} />
      <ReleaseNotice release={release} releasing={releasing} />
      <div className="lq-page-actions">
        <DisabledReason reason={t('inventory.allocation.holds.askReason')}>
          {t('inventory.allocation.holds.ask')}
        </DisabledReason>
      </div>
      {releasing ? (
        <ConfirmDialog
          open
          danger
          titleKey="inventory.allocation.holds.releaseTitle"
          body={t('inventory.allocation.holds.releaseBody', { number: releasing.number })}
          confirmKey="inventory.allocation.holds.release"
          busy={release.isBusy}
          onConfirm={() => void release.confirm(releasing.reservationId)}
          onCancel={() => setReleasing(null)}
        />
      ) : null}
    </SectionCard>
  );
}
