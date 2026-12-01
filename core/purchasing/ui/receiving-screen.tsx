import { DiscrepancyForm, type DiscrepancyDraft } from './discrepancy-form';
import type { PurchasingReceivingApi } from './purchasing-read-api';
import { ReceivingActions } from './receiving-actions';
import { ReceivingLine } from './receiving-line';
import { useReceivingSession, type ReceivingSession } from './receiving-session';

export interface ReceivingScreenProps {
  api: PurchasingReceivingApi;
  expectedReceiptId: string;
  defaultLocationId: string;
  locations: readonly { id: string; code: string }[];
  reasonOptions: readonly { code: string; label: string }[];
  canApprove: boolean;
  onConfirmed: (goodsReceiptId: string) => void;
}

function ReceivingLines(props: {
  session: ReceivingSession;
  locations: readonly { id: string; code: string }[];
}) {
  return (
  );
}

function ReceivingWorkspace(props: {
  session: ReceivingSession;
  locations: readonly { id: string; code: string }[];
  reasonOptions: readonly { code: string; label: string }[];
  canApprove: boolean;
}) {
  const t = useMessages();
  const discrepancyLine = session.lines.find(
    (line) => line.purchaseOrderLineId === session.discrepancyLineId,
  );
  return (
      {discrepancyLine ? (
        <DiscrepancyForm
          open
          unit={discrepancyLine.expectedQuantity.unit}
          reasonOptions={props.reasonOptions}
          onCancel={() => session.setDiscrepancyLineId(null)}
          onAdd={(discrepancy: DiscrepancyDraft) => {
            session.addDiscrepancy(discrepancyLine.purchaseOrderLineId, discrepancy);
          }}
        />
      ) : null}
  );
}

/** Count goods against an expected receipt, record discrepancies, save and confirm. */
export function ReceivingScreen({
  api,
  expectedReceiptId,
  defaultLocationId,
  locations,
  reasonOptions,
  canApprove,
  onConfirmed,
}: ReceivingScreenProps) {
  const session = useReceivingSession({
    api,
    expectedReceiptId,
    defaultLocationId,
    onConfirmed,
  });
  if (session.loadState.kind === 'failed') {
  }
  if (session.loadState.kind === 'missing') {
  }
  return (
    <ReceivingWorkspace
      session={session}
      locations={locations}
      reasonOptions={reasonOptions}
      canApprove={canApprove}
    />
  );
}
