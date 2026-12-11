import { useCallback, useEffect, useState } from 'react';
import {
  allocateCommandSchema,
  allocationErrors,
  inventoryCommandErrors,
  type AllocationProposal,
} from '@loomtiq/contracts';
import { branchPlainDate, useIntentCommandId } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { InventoryCommandFailure } from './http-inventory-command-api';
import type { MaterialRequestApi } from './material-request-api';

type ProposalState =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; proposal: AllocationProposal };

export interface UseAllocateOptions {
  api: MaterialRequestApi;
  requestLineIds: readonly string[];
  /** Runs once the allocation is saved. */
  onAllocated: () => void;
}

type Messages = ReturnType<typeof useMessages>;

function failureWords(error: unknown, t: Messages): string {
  if (!(error instanceof InventoryCommandFailure)) {
    return t('inventory.allocate.error.send');
  }
  if (error.code === inventoryCommandErrors.insufficientStock.code) {
    return t('inventory.allocate.error.insufficientStock');
  }
  if (error.code === allocationErrors.noAllocationPolicy.code) {
    return t('inventory.allocate.error.noPolicy');
  }
  return error.message;
}

/** Reads what would be held for the lines, and sends one allocate command when the user confirms. */
export function useAllocate({ api, requestLineIds, onAllocated }: UseAllocateOptions) {
  const t = useMessages();
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const [proposal, setProposal] = useState<ProposalState>({ kind: 'loading' });
  const [failure, setFailure] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  // The caller may build the array on every render; the joined ids say whether the lines changed.
  const lineKey = requestLineIds.join(',');

  const readProposal = useCallback(() => {
    setProposal({ kind: 'loading' });
    api.proposal({ requestLineIds: lineKey.split(',') }).then(
      (read) => {
        setProposal({ kind: 'ready', proposal: read });
      },
      () => {
        setProposal({ kind: 'failed' });
      },
    );
  }, [api, lineKey]);

  useEffect(readProposal, [readProposal]);

  async function confirm() {
    const command = allocateCommandSchema.safeParse({
      commandId: ids.commandIdFor(lineKey),
      businessDate: branchPlainDate(new Date(), timeZone),
      requestLineIds,
    });
    if (!command.success) {
      setFailure(t('inventory.allocate.error.invalid'));
      return;
    }
    setFailure(null);
    setIsBusy(true);
    try {
      await api.allocate(command.data);
      ids.finish();
      onAllocated();
    } catch (error) {
      setFailure(failureWords(error, t));
      if (error instanceof InventoryCommandFailure) {
        ids.finish();
        if (error.code === inventoryCommandErrors.insufficientStock.code) {
          readProposal();
        }
      }
    } finally {
      setIsBusy(false);
    }
  }

  return { proposal, failure, isBusy, confirm };
}
