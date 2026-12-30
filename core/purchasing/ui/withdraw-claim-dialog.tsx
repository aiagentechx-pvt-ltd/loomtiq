import { useState } from 'react';
import { withdrawSupplierClaimSchema, type SupplierClaimDetail } from '@loomtiq/contracts';
import { newCommandId } from '@loomtiq/ui/form';
import { ClaimDialogFrame } from './claim-dialog-frame';
import { ClaimReasonField } from './claim-reason-field';
import type { SupplierClaimsApi } from './supplier-claims-api';
import { useClaimCommand } from './use-claim-command';

export interface ClaimChangeDialogProps {
  api: SupplierClaimsApi;
  claim: SupplierClaimDetail;
  onCancel: () => void;
  /** The claim was changed, or has to be read again. */
  onChanged: () => void;
}

/** Withdraws all that is still open of a claim, with a written reason. */
export function WithdrawClaimDialog({ api, claim, onCancel, onChanged }: ClaimChangeDialogProps) {
  const [commandId] = useState(newCommandId);
  const [reason, setReason] = useState('');
  const sending = useClaimCommand({ post: api.withdrawClaim, onChanged });
  const command =
    withdrawSupplierClaimSchema.safeParse({
      commandId,
      claimId: claim.id,
      expectedVersion: claim.version,
      reason,
    }).data ?? null;
  return (
    <ClaimDialogFrame
      claim={claim}
      titleKey="purchasing.claims.withdraw.title"
      confirmKey="purchasing.claims.withdraw"
      sending={sending}
      isComplete={command !== null}
      onConfirm={() => void sending.submit(command)}
      onCancel={onCancel}
      onReload={onChanged}
    >
      <ClaimReasonField reason={reason} onChange={setReason} />
    </ClaimDialogFrame>
  );
}
