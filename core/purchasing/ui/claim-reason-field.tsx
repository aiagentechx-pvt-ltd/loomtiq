import { purchasingLimits } from '@loomtiq/contracts';
import { TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';

/** The written reason for a claim settled without goods or withdrawn. */
export function ClaimReasonField({
  reason,
  onChange,
}: {
  reason: string;
  onChange: (reason: string) => void;
}) {
  const t = useMessages();
  return (
    <TextField
      name="claimReason"
      labelKey="purchasing.claims.reason"
      value={reason}
      error={
        reason.trim().length > purchasingLimits.reasonLength
          ? t('purchasing.claims.reasonTooLong', { max: purchasingLimits.reasonLength })
          : undefined
      }
      onChange={onChange}
      required
      multiline
    />
  );
}
