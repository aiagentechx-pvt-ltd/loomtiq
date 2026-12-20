import { LookupSelect, MultiLookupSelect, TextField } from '@loomtiq/ui/form';
import { translate } from '@loomtiq/ui/shell';
import type { Errors, InviteDraft, Lookups, SupplierChoice } from './supplier-invite-model';
import { IdentityCheckFields } from './user-screen';

export interface FieldsProps {
  draft: InviteDraft;
  errors: Errors;
  busy: boolean;
  lookups: Lookups;
  onChange: (patch: Partial<InviteDraft>) => void;
}

export function WhoFields({
  draft,
  errors,
  busy,
  lookups,
  suppliers,
  onChange,
  onSupplier,
}: FieldsProps & {
  suppliers: readonly SupplierChoice[];
  onSupplier: (partyId: string) => void;
}) {
  return (
    <>
      <LookupSelect
        labelKey="access.supplierInvite.supplier"
        name="partyId"
        value={draft.partyId}
        disabled={busy}
        required
        options={suppliers.map((item) => ({ value: item.id, label: `${item.code} ${item.name}` }))}
        error={errors.partyId}
        onChange={onSupplier}
      />
      <TextField
        labelKey="access.supplierInvite.loginId"
        name="loginId"
        value={draft.loginId}
        disabled={busy}
        required
        hint={translate('access.supplierInvite.loginIdHint')}
        error={errors.loginId}
        onChange={(loginId) => onChange({ loginId })}
      />
      <div className="lq-field-row">
        <TextField
          labelKey="access.supplierInvite.name"
          name="displayName"
          value={draft.displayName}
          disabled={busy}
          required
          error={errors.displayName}
          onChange={(displayName) => onChange({ displayName })}
        />
        <LookupSelect
          labelKey="access.supplierInvite.role"
          name="roleId"
          value={draft.roleId}
          disabled={busy}
          required
          hint={translate('access.supplierInvite.roleHint')}
          options={lookups.kind === 'ready' ? lookups.roles : []}
          loading={lookups.kind === 'loading'}
          error={errors.roleId}
          onChange={(roleId) => onChange({ roleId })}
        />
      </div>
    </>
  );
}

export function BranchFields({
  draft,
  errors,
  busy,
  lookups,
  onChange,
  onBranches,
}: FieldsProps & { onBranches: (branchIds: string[]) => void }) {
  const places = lookups.kind === 'ready' ? lookups.places : [];
  return (
    <>
      <MultiLookupSelect
        labelKey="access.supplierInvite.branches"
        name="branchIds"
        values={draft.branchIds}
        disabled={busy}
        required
        loading={lookups.kind === 'loading'}
        placeholder={translate('access.supplierInvite.branchesPlaceholder')}
        hint={translate('access.supplierInvite.branchesHint')}
        options={places.map((place) => ({ value: place.id, label: place.name }))}
        error={errors.branchIds}
        onChange={onBranches}
      />
      <LookupSelect
        labelKey="access.supplierInvite.defaultBranch"
        name="defaultBranchId"
        value={draft.defaultBranchId}
        disabled={busy}
        required
        options={places
          .filter((place) => draft.branchIds.includes(place.id))
          .map((place) => ({ value: place.id, label: place.name }))}
        error={errors.defaultBranchId}
        onChange={(defaultBranchId) => onChange({ defaultBranchId })}
      />
    </>
  );
}

/** The identity check: the fields the create and fulfil screens use, with the time of the check. */
export function CheckFields({ draft, errors, busy, onChange }: Omit<FieldsProps, 'lookups'>) {
  return (
    <IdentityCheckFields
      draft={draft.check}
      disabled={busy}
      errors={{
        method: errors['identityCheck.method'],
        checkedBy: errors['identityCheck.checkedBy'],
      }}
      onChange={(check) => onChange({ check })}
    >
      <TextField
        labelKey="access.supplierInvite.when"
        name="identityCheck.checkedAt"
        value={draft.when}
        disabled={busy}
        required
        hint={translate('access.supplierInvite.whenHint')}
        error={errors['identityCheck.checkedAt']}
        onChange={(when) => onChange({ when })}
      />
    </IdentityCheckFields>
  );
}
