import { useState } from 'react';
import { FormDialog, useIntentCommandId } from '@loomtiq/ui/form';
import { translate, useBranchClock } from '@loomtiq/ui/shell';
import type { InviteSupplierUserResult } from '@loomtiq/contracts';
import { BranchFields, CheckFields, WhoFields } from './supplier-invite-fields';
import {
  sendInvite,
  useInviteDraft,
  useLookups,
  type Errors,
  type Lookups,
  type SupplierChoice,
  type SupplierInviteApi,
} from './supplier-invite-model';
import { SupplierInviteOutcome } from './supplier-invite-outcome';

export type { SupplierChoice, SupplierInviteApi };

export interface SupplierInviteDialogProps {
  open: boolean;
  api: SupplierInviteApi;
  suppliers: readonly SupplierChoice[];
  /** Whether the person may issue a new password to someone who was invited before. */
  canResetPassword: boolean;
  onClose: () => void;
}

/**
 * A buyer invites a person at a supplier and sees the temporary password once. Closed, it renders
 * nothing, so the form and the password never outlive the dialog.
 */
export function SupplierInviteDialog({ open, ...props }: SupplierInviteDialogProps) {
  return open ? <InviteDialog {...props} /> : null;
}

/** The form, then the answer to it. Each part starts empty when the other is shown. */
function InviteDialog({
  api,
  suppliers,
  canResetPassword,
  onClose,
}: Omit<SupplierInviteDialogProps, 'open'>) {
  const [invited, setInvited] = useState<InviteSupplierUserResult | null>(null);
  if (invited) {
    return (
      <SupplierInviteOutcome
        title={translate('access.supplierInvite.title')}
        invited={invited}
        api={api}
        canResetPassword={canResetPassword}
        onClose={() => {
          setInvited(null);
          onClose();
        }}
      />
    );
  }
  return <InviteForm api={api} suppliers={suppliers} onInvited={setInvited} onClose={onClose} />;
}

interface Refusal {
  errors: Errors;
  summary: string | null;
}

const NOT_REFUSED: Refusal = { errors: {}, summary: null };

function InviteForm({
  api,
  suppliers,
  onInvited,
  onClose,
}: Pick<SupplierInviteDialogProps, 'api' | 'suppliers' | 'onClose'> & {
  onInvited: (result: InviteSupplierUserResult) => void;
}) {
  const lookups = useLookups(api);
  const intent = useIntentCommandId();
  const { timeZone } = useBranchClock();
  const form = useInviteDraft(suppliers, timeZone);
  const [refusal, setRefusal] = useState(NOT_REFUSED);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    setBusy(true);
    const sent = await sendInvite(api, form.draft, {
      commandIdFor: intent.commandIdFor,
      timeZone,
    });
    setBusy(false);
    if (sent.kind === 'done') {
      intent.finish();
      onInvited(sent.result);
    } else {
      setRefusal({ errors: sent.errors, summary: sent.summary });
    }
  };
  const closeUnlessSending = () => {
    // A send in flight must finish: closing now would drop the password it is about to return.
    if (busy) {
      return;
    }
    form.reset();
    setRefusal(NOT_REFUSED);
    intent.finish();
    onClose();
  };

  return (
    <FormDialog
      open
      title={translate('access.supplierInvite.title')}
      confirmLabel={translate('access.supplierInvite.submit')}
      busy={busy}
      confirmDisabled={lookups.kind !== 'ready'}
      onConfirm={() => {
        void submit();
      }}
      onCancel={closeUnlessSending}
    >
      <FormBody {...{ lookups, busy, suppliers, form }} {...refusal} />
    </FormDialog>
  );
}

function FormBody({
  lookups,
  busy,
  suppliers,
  form,
  errors,
  summary,
}: {
  lookups: Lookups;
  busy: boolean;
  suppliers: readonly SupplierChoice[];
  form: ReturnType<typeof useInviteDraft>;
  errors: Errors;
  summary: string | null;
}) {
  const { draft } = form;
  return (
    <>
      {summary ? <p role="alert">{summary}</p> : null}
      {lookups.kind === 'failed' ? (
        <p role="alert">{translate('access.supplierInvite.loadFailed')}</p>
      ) : null}
      <WhoFields
        {...{ lookups, busy, suppliers, errors, draft }}
        onChange={form.change}
        onSupplier={form.chooseSupplier}
      />
      <BranchFields
        {...{ lookups, busy, errors, draft }}
        onChange={form.change}
        onBranches={form.setBranches}
      />
      <CheckFields {...{ busy, errors, draft }} onChange={form.change} />
    </>
  );
}
