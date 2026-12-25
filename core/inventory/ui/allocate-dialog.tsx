import type { AllocationBoardRow, AllocationProposal } from '@loomtiq/contracts';
import { parseDecimal } from '@loomtiq/decimal';
import { ErrorState, FormDialog, InlineAlert, LoadingState, quantityText } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { MaterialRequestApi } from './material-request-api';
import { useAllocate } from './use-allocate';

export interface AllocateDialogProps {
  api: MaterialRequestApi;
  /** The board rows being allocated, in the order shown. */
  rows: readonly AllocationBoardRow[];
  onClose: () => void;
  /** Runs once the allocation is saved, before the dialog closes. */
  onAllocated: () => void;
}

/**
 * Free stock passed over for its expiry date. Only this reason is shown: it is the one that leaves a
 * line short beside stock the storekeeper can see. Stock another line holds has nothing free left.
 */
function freeStockExpiredByNeed(line: AllocationProposal['lines'][number]) {
  return line.skipped.filter(
    ({ reason, quantity }) => reason === 'expired' && !parseDecimal(quantity.value).isZero(),
  );
}

/** What will be held for each line and from which place, what expires too soon, and what is short. */
export function AllocateDialog({ api, rows, onClose, onAllocated }: AllocateDialogProps) {
  const t = useMessages();
  const { proposal, failure, isBusy, confirm } = useAllocate({
    api,
    requestLineIds: rows.map((row) => row.requestLineId),
    onAllocated,
  });

  return (
    <FormDialog
      open
      title={t('inventory.allocate.title')}
      confirmLabel={t('inventory.allocate.confirm')}
      confirmDisabled={proposal.kind !== 'ready'}
      busy={isBusy}
      onConfirm={() => void confirm()}
      onCancel={onClose}
    >
      {failure === null ? null : <InlineAlert tone="error" title={failure} />}
      {proposal.kind === 'loading' ? <LoadingState /> : null}
      {proposal.kind === 'failed' ? <ErrorState titleKey="inventory.allocate.error.load" /> : null}
      {proposal.kind === 'ready'
        ? proposal.proposal.lines.map((line) => {
            const row = rows.find((candidate) => candidate.requestLineId === line.requestLineId);
            return (
              <section key={line.requestLineId} aria-label={row?.number}>
                <h3>
                  {row?.number} · {row?.item.code} {row?.item.name}
                </h3>
                <ul>
                  {line.taken.map((taken) => (
                    <li key={taken.stockKeyId}>
                      {t('inventory.allocate.hold', {
                        quantity: quantityText(taken.quantity),
                        location: taken.location.code,
                      })}
                    </li>
                  ))}
                  {freeStockExpiredByNeed(line).map((expired) => (
                    <li key={expired.stockKeyId}>
                      {t('inventory.allocate.skipped.expired', {
                        quantity: quantityText(expired.quantity),
                        location: expired.location.code,
                      })}
                    </li>
                  ))}
                </ul>
                {parseDecimal(line.short.value).isZero() ? null : (
                  <p>{t('inventory.allocate.short', { quantity: quantityText(line.short) })}</p>
                )}
              </section>
            );
          })
        : null}
    </FormDialog>
  );
}
