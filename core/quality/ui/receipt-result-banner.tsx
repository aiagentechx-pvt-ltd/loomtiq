import type { RequestReceiptResult } from '@loomtiq/contracts';
import { InlineAlert } from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import { reasonCodeLabel } from './disposition-reason-options';

export interface ReceiptResultBannerProps {
  result: RequestReceiptResult;
}

/** The receipt pass or fail recorded for this request's source, above the disposition choices. */
export function ReceiptResultBanner({ result }: ReceiptResultBannerProps) {
  const t = useMessages();
  const clock = useBranchClock();
  const recordedAt = clock.formatDateTime(new Date(result.recordedAt));
  if (result.verdict === 'pass') {
    return (
      <InlineAlert
        tone="info"
        title={t('quality.receipt.banner.pass', {
          who: result.recordedBy,
          when: recordedAt,
        })}
      />
    );
  }
  const reason = result.reasonCode === null ? '—' : reasonCodeLabel(t, result.reasonCode);
  return (
    <InlineAlert
      tone="error"
      title={t('quality.receipt.banner.fail.title', { reason })}
      description={t('quality.receipt.banner.fail.detail', {
        who: result.recordedBy,
        when: recordedAt,
      })}
    />
  );
}
