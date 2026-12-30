import { useState } from 'react';
import {
  identityCheckSchema,
  type InviteSupplierUserResult,
  type TemporaryPasswordIssue,
} from '@loomtiq/contracts';
import { DisabledReason, FormDialog, InlineAlert, Stack } from '@loomtiq/ui/form';
import { Button, translate } from '@loomtiq/ui/shell';
import { presentFailure } from './failure';
import type { SupplierInviteApi } from './supplier-invite-model';
import { usePasswordReset } from './use-password-reset';
import { checkBody, EMPTY_CHECK, IdentityCheckFields, TemporaryPasswordPanel } from './user-screen';

export interface SupplierInviteOutcomeProps {
  title: string;
  invited: InviteSupplierUserResult;
  api: Pick<SupplierInviteApi, 'resetPassword'>;
  /** False without the right to edit users, which the reset command asks for. */
  canResetPassword: boolean;
  onClose: () => void;
}

/**
 * The answer to an invitation: the temporary password, shown once. A person who was invited before
 * has none to show, so a new one can be issued instead.
 */
export function SupplierInviteOutcome({
  title,
  invited,
  api,
  canResetPassword,
  onClose,
}: SupplierInviteOutcomeProps) {
  const [issued, setIssued] = useState(invited.issued);
  const passwordReset = usePasswordReset(api);
  const closeUnlessIssuing = () => {
    // Closing while a reset is on its way would drop the password it is about to return.
    if (!passwordReset.issuing) {
      onClose();
    }
  };
  return (
    <FormDialog open title={title} onCancel={closeUnlessIssuing}>
      {issued ? (
        <TemporaryPasswordPanel view={{ name: invited.loginId, issue: issued }} />
      ) : (
        <InvitedBefore
          invited={invited}
          canResetPassword={canResetPassword}
          passwordReset={passwordReset}
          onIssued={setIssued}
        />
      )}
    </FormDialog>
  );
}

interface ResetFormProps {
  invited: InviteSupplierUserResult;
  passwordReset: ReturnType<typeof usePasswordReset>;
  onIssued: (issue: TemporaryPasswordIssue) => void;
}

function InvitedBefore({
  canResetPassword,
  ...form
}: ResetFormProps & Pick<SupplierInviteOutcomeProps, 'canResetPassword'>) {
  const [isChecking, setIsChecking] = useState(false);
  return (
    <>
      <h3>{form.invited.loginId}</h3>
      <InlineAlert
        tone="info"
        title={translate('access.supplierInvite.repeat')}
        action={
          canResetPassword && !isChecking
            ? {
                label: translate('access.person.reset'),
                button: true,
                onClick: () => {
                  setIsChecking(true);
                },
              }
            : undefined
        }
        end={
          canResetPassword ? undefined : (
            <DisabledReason reason={translate('access.supplierInvite.resetNotAllowed')}>
              {translate('access.person.reset')}
            </DisabledReason>
          )
        }
      />
      {isChecking ? <ResetForm {...form} /> : null}
    </>
  );
}

/** The identity check of who is asking, then the reset. */
function ResetForm({ invited, passwordReset, onIssued }: ResetFormProps) {
  const [check, setCheck] = useState(EMPTY_CHECK);
  const [problem, setProblem] = useState<string | null>(null);

  async function issuePassword() {
    setProblem(null);
    const parsed = identityCheckSchema.safeParse(checkBody(check));
    if (!parsed.success) {
      setProblem(parsed.error.issues[0]?.message ?? translate('access.resetPassword.failed'));
      return;
    }
    const reset = await passwordReset.issue(invited.userId, parsed.data);
    if (reset.ok) {
      onIssued(reset.data);
    } else {
      setProblem(presentFailure(reset.failure, []).message);
    }
  }

  return (
    <Stack>
      <IdentityCheckFields draft={check} disabled={passwordReset.issuing} onChange={setCheck} />
      {problem ? <p role="alert">{problem}</p> : null}
      <Button
        primary
        disabled={passwordReset.issuing}
        onClick={() => {
          void issuePassword();
        }}
      >
        {translate('access.resetPassword.action')}
      </Button>
    </Stack>
  );
}
