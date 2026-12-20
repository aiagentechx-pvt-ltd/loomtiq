import { useState } from 'react';
import { DisabledReason, FormDialog, InlineAlert, useIntentCommandId } from '@loomtiq/ui/form';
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
import { TemporaryPasswordPanel } from './user-screen';

export type { SupplierChoice, SupplierInviteApi };

export interface SupplierInviteDialogProps {
  open: boolean;
  api: SupplierInviteApi;
  suppliers: readonly SupplierChoice[];
  onClose: () => void;
}

type InviteView =
  | { kind: 'form'; errors: Errors; summary: string | null }
  | { kind: 'done'; result: InviteSupplierUserResult };

const EDITING: InviteView = { kind: 'form', errors: {}, summary: null };

/**
 * A buyer invites a person at a supplier and sees the temporary password once. Closed, it renders
 * nothing, so the form and the password never outlive the dialog.
 */
export function SupplierInviteDialog({ open, ...props }: SupplierInviteDialogProps) {
  return open ? <InviteDialog {...props} /> : null;
}

function InviteDialog({ api, suppliers, onClose }: Omit<SupplierInviteDialogProps, 'open'>) {
  const lookups = useLookups(api);
  const intent = useIntentCommandId();
  const { timeZone } = useBranchClock();
  const form = useInviteDraft(suppliers, timeZone);
  const [view, setView] = useState<InviteView>(EDITING);
  const [busy, setBusy] = useState(false);

  const close = () => {
    form.reset();
    setView(EDITING);
    intent.finish();
    onClose();
  };
  const submit = async () => {
    setBusy(true);
    const sent = await sendInvite(api, form.draft, {
      commandIdFor: intent.commandIdFor,
      timeZone,
    });
    setBusy(false);
    if (sent.kind === 'done') {
      intent.finish();
      setView(sent);
    } else {
      setView({ kind: 'form', errors: sent.errors, summary: sent.summary });
    }
  };

  const closeUnlessSending = () => {
    // A send in flight must finish: closing now would drop the password it is about to return.
    if (!busy) {
      close();
    }
  };
  const title = translate('access.supplierInvite.title');

  if (view.kind === 'done') {
    return (
      <FormDialog open title={title} onCancel={closeUnlessSending}>
        <InviteOutcomePanel result={view.result} />
      </FormDialog>
    );
  }
  return (
    <FormDialog
      open
      title={title}
      confirmLabel={translate('access.supplierInvite.submit')}
      busy={busy}
      confirmDisabled={lookups.kind !== 'ready'}
      onConfirm={() => {
        void submit();
      }}
      onCancel={closeUnlessSending}
    >
      <FormBody
        {...{ lookups, busy, suppliers, form }}
        errors={view.errors}
        summary={view.summary}
      />
    </FormDialog>
  );
}

function InviteOutcomePanel({ result }: { result: InviteSupplierUserResult }) {
  if (result.issued) {
    return <TemporaryPasswordPanel view={{ name: result.loginId, issue: result.issued }} />;
  }
  return (
    <>
      <h3>{result.loginId}</h3>
      <InlineAlert
        tone="info"
        title={translate('access.supplierInvite.repeat')}
        end={
          <DisabledReason reason={translate('access.supplierInvite.resetElsewhere')}>
            {translate('access.person.reset')}
          </DisabledReason>
        }
      />
    </>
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
