import { useMessages } from '@loomtiq/ui/shell';
import { claimLimitPassedBy } from './claim-replacement-logic';
import { claimableText } from './claim-replacements';
import { DiscrepancyForm, type DiscrepancyDraft } from './discrepancy-form';
import type { PurchasingReceivingApi } from './purchasing-read-api';
import { lotsOfOrderLine, rowKeyOf } from './receiving-lots';
import type { ReceivingSession } from './receiving-session';

/** The form that adds a discrepancy to the line it was opened for. */
export function ReceivingDiscrepancyDialog(props: {
  api: PurchasingReceivingApi;
  session: ReceivingSession;
  reasonOptions: readonly { code: string; label: string }[];
}) {
  const t = useMessages();
  const { session } = props;
  const discrepancyLine = session.lines.find(
    (line) => rowKeyOf(line) === session.discrepancyRowKey,
  );
  if (!discrepancyLine) return null;
  const { unit } = discrepancyLine.expectedQuantity;
  const lots = lotsOfOrderLine(session.lines, discrepancyLine.purchaseOrderLineId);
  const refusalOf = (discrepancy: DiscrepancyDraft) => {
    const claimable = claimLimitPassedBy(discrepancy, discrepancyLine, lots);
    return claimable === null ? null : claimableText({ value: claimable, unit }, t);
  };
  return (
    <DiscrepancyForm
      open
      unit={unit}
      reasonOptions={props.reasonOptions}
      uploadPhoto={(file) => props.api.uploadPhoto(file)}
      photoLimit={session.discrepancyPhotoLimit}
      onCancel={() => session.setDiscrepancyRowKey(null)}
      refusalOf={refusalOf}
      onAdd={(discrepancy: DiscrepancyDraft) => {
        session.addDiscrepancy(rowKeyOf(discrepancyLine), discrepancy);
      }}
    />
  );
}
