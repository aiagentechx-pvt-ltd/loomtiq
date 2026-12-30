import type { ReactNode } from 'react';
import type { SupplierClaimDetail } from '@loomtiq/contracts';
import { FormDialog, InlineAlert, LockedFields, quantityText, Stack } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import { claimOrderLineText } from './supplier-claim-words';
import type { useClaimCommand } from './use-claim-command';

export interface ClaimDialogFrameProps {
  claim: SupplierClaimDetail;
  titleKey: MessageKey;
  confirmKey: MessageKey;
  sending: Pick<ReturnType<typeof useClaimCommand>, 'problem' | 'isBusy' | 'isHeld' | 'isLocked'>;
  isComplete: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** Reads the claim again, for a refusal that says it has changed. */
  onReload: () => void;
  children: ReactNode;
}

/** What settling and withdrawing share: what is open, a refusal, and fields locked while a command is on its way. */
export function ClaimDialogFrame(props: ClaimDialogFrameProps) {
  const t = useMessages();
  const { claim, sending } = props;
  const { problem } = sending;
  // A command on its way cannot be called back, so the dialog waits for its answer.
  const cancelUnlessBusy = () => {
    if (!sending.isBusy) props.onCancel();
  };
  return (
    <FormDialog
      open
      title={t(props.titleKey)}
      confirmLabel={t(props.confirmKey)}
      confirmDisabled={!props.isComplete && !sending.isHeld}
      busy={sending.isBusy}
      onConfirm={props.onConfirm}
      onCancel={cancelUnlessBusy}
    >
      <Stack>
        {problem ? (
          <InlineAlert
            tone="error"
            title={problem.words}
            action={
              problem.canReload
                ? { label: t('purchasing.claims.reload'), onClick: props.onReload }
                : undefined
            }
          />
        ) : null}
        <p>
          {t('purchasing.claims.openOf', {
            orderLine: claimOrderLineText(claim, t),
            open: quantityText(claim.openQuantity),
            claimed: quantityText(claim.quantity),
          })}
        </p>
        <LockedFields isLocked={sending.isLocked}>
          <Stack>{props.children}</Stack>
        </LockedFields>
      </Stack>
    </FormDialog>
  );
}
