import { useState } from 'react';
import {
  gatePassErrors,
  issueGatePassSchema,
  type GatePassSheet as GatePassSheetData,
} from '@loomtiq/contracts';
import {
  branchPlainDate,
  Button,
  InlineAlert,
  TextField,
  useIntentCommandId,
} from '@loomtiq/ui/form';
import { useBranchClock, useMessages } from '@loomtiq/ui/shell';
import type { GatePassApi } from './purchasing-read-api';

export interface GatePassIssueFormProps {
  api: GatePassApi;
  expectedReceipt: GatePassSheetData['expectedReceipt'];
  /** Called when the sheet should load again; `notice` is the refusal to keep showing. */
  onChanged: (notice?: string) => void;
}

const reloadingRefusals: readonly string[] = [
  gatePassErrors.gatePassAlreadyIssued.code,
  gatePassErrors.expectedReceiptNotSubmitted.code,
];

function firstMessageByField(
  issues: readonly { path: readonly PropertyKey[]; message: string }[],
): Record<string, string> {
  const messages: Record<string, string> = {};
  for (const { path, message } of issues) {
    messages[path.join('.')] ??= message;
  }
  return messages;
}

function useIssueGatePass(args: {
  api: GatePassApi;
  expectedReceiptId: string;
  onChanged: GatePassIssueFormProps['onChanged'];
}) {
  const { timeZone } = useBranchClock();
  const t = useMessages();
  const ids = useIntentCommandId();
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function issue(typed: { vehicleRef: string; driverName: string; sealRef: string }) {
    const sealRef = typed.sealRef.trim();
    const body = {
      expectedReceiptId: args.expectedReceiptId,
      vehicleRef: typed.vehicleRef,
      driverName: typed.driverName,
      sealRef: sealRef === '' ? null : sealRef,
    };
    const parsed = issueGatePassSchema.safeParse({
      ...body,
      commandId: ids.commandIdFor(JSON.stringify(body)),
      businessDate: branchPlainDate(new Date(), timeZone),
    });
    if (!parsed.success) {
      setFieldErrors(firstMessageByField(parsed.error.issues));
      setRefusal(null);
      return;
    }
    setFieldErrors({});
    setRefusal(null);
    setBusy(true);
    try {
      const result = await args.api.issueGatePass(parsed.data);
      if (result.ok) {
        ids.finish();
        args.onChanged();
      } else if (reloadingRefusals.includes(result.failure.code)) {
        args.onChanged(result.failure.message);
      } else {
        setRefusal(result.failure.message);
      }
    } catch {
      setRefusal(t('purchasing.gatePass.issue.networkError'));
    } finally {
      setBusy(false);
    }
  }

  return { fieldErrors, refusal, busy, issue };
}

/** Vehicle (from the expected receipt when it names one), driver and seal, and the Issue button. */
export function GatePassIssueForm({ api, expectedReceipt, onChanged }: GatePassIssueFormProps) {
  const t = useMessages();
  const [vehicleRef, setVehicleRef] = useState(expectedReceipt.vehicleRef ?? '');
  const [driverName, setDriverName] = useState('');
  const [sealRef, setSealRef] = useState('');
  const state = useIssueGatePass({ api, expectedReceiptId: expectedReceipt.id, onChanged });

  if (expectedReceipt.status !== 'submitted') {
    return <InlineAlert tone="info" title={t('purchasing.gatePass.issue.notSubmitted')} />;
  }
  return (
    <section className="lq-section-card" aria-label={t('purchasing.gatePass.issue.title')}>
      <h2 className="lq-section-card-title">{t('purchasing.gatePass.issue.title')}</h2>
      <div className="lq-section-card-body">
        <div className="lq-form-grid">
          <TextField
            labelKey="purchasing.gatePass.vehicle"
            name="vehicleRef"
            value={vehicleRef}
            required
            error={state.fieldErrors.vehicleRef}
            onChange={setVehicleRef}
          />
          <TextField
            labelKey="purchasing.gatePass.driver"
            name="driverName"
            value={driverName}
            required
            error={state.fieldErrors.driverName}
            onChange={setDriverName}
          />
          <TextField
            labelKey="purchasing.gatePass.seal"
            name="sealRef"
            value={sealRef}
            optional
            error={state.fieldErrors.sealRef}
            onChange={setSealRef}
          />
        </div>
        {state.refusal ? <InlineAlert tone="error" title={state.refusal} /> : null}
        <div className="lq-sticky-actions">
          <Button
            primary
            disabled={state.busy}
            onClick={() => void state.issue({ vehicleRef, driverName, sealRef })}
          >
            {t('purchasing.gatePass.issue.submit')}
          </Button>
        </div>
      </div>
    </section>
  );
}
