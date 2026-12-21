import { useCallback, useEffect, useState } from 'react';
import {
  allocateCommandSchema,
  allocationErrors,
  inventoryCommandErrors,
  type AllocateCommand,
  type AllocationProposal,
} from '@loomtiq/contracts';
import { branchPlainDate, useHeldCommand, useIntentCommandId } from '@loomtiq/ui/form';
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

function refusalWords(error: InventoryCommandFailure, t: Messages): string {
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
  const { held, send, notJudgedWords } = useHeldCommand<AllocateCommand>();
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

  function newCommand(): AllocateCommand | undefined {
    return allocateCommandSchema.safeParse({
      commandId: ids.commandIdFor(lineKey),
      businessDate: branchPlainDate(new Date(), timeZone),
      requestLineIds,
    }).data;
  }

  async function confirm() {
    const command = held ?? newCommand();
    if (command === undefined) {
      setFailure(t('inventory.allocate.error.invalid'));
      return;
    }
    setFailure(null);
    setIsBusy(true);
    try {
      await send(command, (sent) => api.allocate(sent));
      ids.finish();
      onAllocated();
    } catch (error) {
      if (!(error instanceof InventoryCommandFailure)) {
        setFailure(notJudgedWords(error));
        return;
      }
      setFailure(refusalWords(error, t));
      ids.finish();
      if (error.code === inventoryCommandErrors.insufficientStock.code) {
        readProposal();
      }
    } finally {
      setIsBusy(false);
    }
  }

  return { proposal, failure, isBusy, confirm };
}
