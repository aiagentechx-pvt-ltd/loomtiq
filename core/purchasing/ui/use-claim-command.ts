import { useState } from 'react';
import { supplierClaimErrors } from '@loomtiq/contracts';
import { useHeldCommand } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import { WriteErrorCode } from '@loomtiq/write/envelope';
import { refusalText } from './purchasing-error-messages';
import type { SupplierClaimWriteResult } from './supplier-claims-api';

/** Why the claim was not changed. Reading it again helps when it is no longer what is shown. */
interface ClaimProblem {
  words: string;
  canReload: boolean;
}

const claimChangedCodes: readonly string[] = [
  supplierClaimErrors.claimNotOpen.code,
  supplierClaimErrors.settlesMoreThanOpen.code,
  supplierClaimErrors.receiptSettlesTooMuch.code,
  WriteErrorCode.conflict,
];

/** Sends a settlement or a withdrawal. While a send has no known answer the same command is sent again unchanged. */
export function useClaimCommand<Command extends object>(args: {
  post: (command: Command) => Promise<SupplierClaimWriteResult>;
  onChanged: () => void;
}) {
  const t = useMessages();
  const [problem, setProblem] = useState<ClaimProblem | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const { held, send, notJudgedWords } = useHeldCommand<Command>();

  async function submit(built: Command | null) {
    const command = held ?? built;
    if (command === null || isBusy) return;
    setIsBusy(true);
    try {
      const answer = await send(command, args.post);
      if (answer.ok) {
        args.onChanged();
        return;
      }
      setProblem({
        words: refusalText(answer.failure, t),
        canReload: claimChangedCodes.includes(answer.failure.code),
      });
    } catch (error) {
      setProblem({ words: notJudgedWords(error), canReload: false });
    } finally {
      setIsBusy(false);
    }
  }

  return { problem, isBusy, isHeld: held !== null, isLocked: isBusy || held !== null, submit };
}
