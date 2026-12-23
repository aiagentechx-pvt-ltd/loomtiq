import { useState } from 'react';
import {
  gatePassErrors,
  issueGatePassSchema,
  type GatePassSheet as GatePassSheetData,
  type IssueGatePassInput,
} from '@loomtiq/contracts';
import {
  branchPlainDate,
  Button,
  HeldCommandNotice,
  InlineAlert,
  LockedFields,
  TextField,
  useHeldCommand,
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

interface TypedGatePass {
  vehicleRef: string;
  driverName: string;
  sealRef: string;
}

/**
 * The one issue command of the receipt. While its result is not known (`held`), the form is locked
 * and the next press sends the same command, with its id and its business date.
 */
function useIssueGatePass(args: {
  api: GatePassApi;
  expectedReceiptId: string;
  onChanged: GatePassIssueFormProps['onChanged'];
}) {
  const { timeZone } = useBranchClock();
  const ids = useIntentCommandId();
  const { held, offer, send, dropOffer, notJudgedWords } = useHeldCommand({
    place: `purchasing.issueGatePass:${args.expectedReceiptId}`,
    schema: issueGatePassSchema,
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [refusal, setRefusal] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  /** The command of what was typed, or null when a field stops it. */
  function newCommand(typed: TypedGatePass): IssueGatePassInput | null {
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
    setFieldErrors(parsed.success ? {} : firstMessageByField(parsed.error.issues));
    return parsed.data ?? null;
  }

  async function issue(typed: TypedGatePass) {
    setRefusal(null);
    const command = held ?? newCommand(typed);
    if (command === null) {
      return;
    }
    setBusy(true);
    try {
      const result = await send(command, (sent) => args.api.issueGatePass(sent));
      if (result.ok) {
        ids.finish();
        args.onChanged();
      } else if (reloadingRefusals.includes(result.failure.code)) {
        args.onChanged(result.failure.message);
      } else {
        setRefusal(result.failure.message);
      }
    } catch (error) {
      setRefusal(notJudgedWords(error));
    } finally {
      setBusy(false);
    }
  }

  function drop() {
    dropOffer();
    setRefusal(null);
  }

  const isLocked = busy || held !== null;
  return { fieldErrors, refusal, busy, isLocked, held, offer, issue, drop };
}

/**
 * The issue form of a submitted receipt; for any other receipt, why there is none. The form is its
 * own component, so that no kept command is held, and no reload warned about, while no form shows.
 */
export function GatePassIssueForm(props: GatePassIssueFormProps) {
  const t = useMessages();
  return props.expectedReceipt.status === 'submitted' ? (
    <SubmittedReceiptForm {...props} />
  ) : (
    <InlineAlert tone="info" title={t('purchasing.gatePass.issue.notSubmitted')} />
  );
}

/** Vehicle (from the expected receipt when it names one), driver and seal, and the Issue button. */
function SubmittedReceiptForm({ api, expectedReceipt, onChanged }: GatePassIssueFormProps) {
  const t = useMessages();
  const [vehicleRef, setVehicleRef] = useState(expectedReceipt.vehicleRef ?? '');
  const [driverName, setDriverName] = useState('');
  const [sealRef, setSealRef] = useState('');
  const state = useIssueGatePass({ api, expectedReceiptId: expectedReceipt.id, onChanged });
  const issueTyped = () => void state.issue({ vehicleRef, driverName, sealRef });

  return (
    <section className="lq-section-card" aria-label={t('purchasing.gatePass.issue.title')}>
      <h2 className="lq-section-card-title">{t('purchasing.gatePass.issue.title')}</h2>
      <div className="lq-section-card-body">
        <HeldCommandNotice
          offer={state.offer}
          subject={state.held?.vehicleRef}
          isBusy={state.busy}
          onSendAgain={issueTyped}
          onDrop={state.drop}
        />
        <LockedFields isLocked={state.isLocked}>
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
        </LockedFields>
        {state.refusal ? <InlineAlert tone="error" title={state.refusal} /> : null}
        <div className="lq-sticky-actions">
          <Button primary disabled={state.busy} onClick={issueTyped}>
            {t('purchasing.gatePass.issue.submit')}
          </Button>
        </div>
      </div>
    </section>
  );
}
