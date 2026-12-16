import { useEffect, useState } from 'react';
import {
  inviteSupplierUserSchema,
  supplierUserErrors,
  type InviteSupplierUserResult,
} from '@loomtiq/contracts';
import { branchCalendarDateToUtc, formatBranchDateTime } from '@loomtiq/ui/form';
import { translate } from '@loomtiq/ui/shell';
import type { AdminFailure, AssignmentPlace, UserAdminApi } from './admin-api';
import { placeFailure } from './failure';
import type { IdentityCheckDraft } from './user-screen';

export type SupplierInviteApi = Pick<
  UserAdminApi,
  'inviteSupplierUser' | 'listRoles' | 'listPlaces'
>;

/** One supplier the buyer may invite a person at. The host supplies the list. */
export interface SupplierChoice {
  id: string;
  code: string;
  name: string;
}

const FIELDS = [
  'partyId',
  'loginId',
  'displayName',
  'roleId',
  'branchIds',
  'defaultBranchId',
  'identityCheck.method',
  'identityCheck.checkedBy',
  'identityCheck.checkedAt',
] as const;

export type Errors = Partial<Record<(typeof FIELDS)[number], string>>;

export interface InviteDraft {
  partyId: string;
  loginId: string;
  displayName: string;
  roleId: string;
  branchIds: string[];
  defaultBranchId: string;
  check: IdentityCheckDraft;
  /** When the check was made, as `26 Oct 2026, 09:14` in the branch zone. */
  when: string;
}

function emptyDraft(timeZone: string): InviteDraft {
  return {
    partyId: '',
    loginId: '',
    displayName: '',
    roleId: '',
    branchIds: [],
    defaultBranchId: '',
    check: { checkedBy: '', method: '' },
    when: formatBranchDateTime(new Date(), timeZone),
  };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WHEN_FORMAT = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4}), (\d{2}):(\d{2})$/;
const MS_PER_MINUTE = 60_000;
const MINUTES_PER_HOUR = 60;

/** The instant a typed time names in the branch zone, or null when it is not a real date and time. */
function branchInstant(text: string, timeZone: string): string | null {
  const found = WHEN_FORMAT.exec(text.trim());
  const day = Number(found?.[1]);
  const month = MONTHS.indexOf(found?.[2] ?? '') + 1;
  const year = Number(found?.[3]);
  const hour = Number(found?.[4]);
  const minute = Number(found?.[5]);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const real =
    month >= 1 && year >= 1900 && day >= 1 && day <= daysInMonth && hour < 24 && minute < 60;
  if (!real) {
    return null;
  }
  const midnight = Date.parse(branchCalendarDateToUtc(year, month, day, timeZone));
  return new Date(midnight + (hour * MINUTES_PER_HOUR + minute) * MS_PER_MINUTE).toISOString();
}

function payloadOf(draft: InviteDraft, timeZone: string) {
  return {
    partyId: draft.partyId,
    loginId: draft.loginId,
    displayName: draft.displayName,
    roleId: draft.roleId,
    branchIds: draft.branchIds,
    defaultBranchId: draft.defaultBranchId,
    identityCheck: {
      ...draft.check,
      // Text that is not a real time goes to the contract, which names the field.
      checkedAt: branchInstant(draft.when, timeZone) ?? draft.when,
    },
  };
}

/** The contract's own message shows at the field a coded refusal names. */
function withContractMessage(failure: AdminFailure): AdminFailure {
  const known = Object.values(supplierUserErrors).find((error) => error.code === failure.code);
  return known
    ? { ...failure, fields: failure.fields?.map((field) => ({ ...field, message: known.message })) }
    : failure;
}

/** IAM reports a taken login on `employeeCode`; the form calls that field Login ID. */
function atLoginId(failure: AdminFailure): AdminFailure {
  return {
    ...failure,
    fields: failure.fields?.map((field) =>
      field.field === 'employeeCode' ? { ...field, field: 'loginId' } : field,
    ),
  };
}

export type InviteSent =
  | { kind: 'done'; result: InviteSupplierUserResult }
  | { kind: 'refused'; errors: Errors; summary: string | null };

async function postInvite(
  api: SupplierInviteApi,
  body: unknown,
): Promise<{ result: InviteSupplierUserResult } | { failure: AdminFailure }> {
  try {
    const sent = await api.inviteSupplierUser(body);
    return sent.ok
      ? { result: sent.data }
      : { failure: atLoginId(withContractMessage(sent.failure)) };
  } catch {
    return { failure: { code: 'WRITE-001', message: translate('access.supplierInvite.failed') } };
  }
}

/** Checks the form against the contract, then sends it. A refusal comes back placed on its fields. */
export async function sendInvite(
  api: SupplierInviteApi,
  draft: InviteDraft,
  { commandIdFor, timeZone }: { commandIdFor: (key: string) => string; timeZone: string },
): Promise<InviteSent> {
  const payload = payloadOf(draft, timeZone);
  const parsed = inviteSupplierUserSchema.safeParse({
    commandId: commandIdFor(JSON.stringify(payload)),
    ...payload,
  });
  const attempt = parsed.success
    ? await postInvite(api, parsed.data)
    : {
        failure: {
          code: 'WRITE-001',
          message: translate('access.supplierInvite.failed'),
          // A field can fail two checks; the first message is the one that names the fix.
          fields: parsed.error.issues
            .map((issue) => ({ field: issue.path.join('.'), message: issue.message }))
            .filter((item, at, all) => all.findIndex((one) => one.field === item.field) === at),
        },
      };
  if ('result' in attempt) {
    return { kind: 'done', result: attempt.result };
  }
  const placed = placeFailure(attempt.failure, FIELDS);
  return { kind: 'refused', errors: placed.errors, summary: placed.summary };
}

export type Lookups =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; roles: { value: string; label: string }[]; places: AssignmentPlace[] };

const ROLE_QUERY = {
  status: 'active',
  page: 1,
  pageSize: 100,
  sortField: 'name',
  sortDirection: 'asc',
} as const;

export function useLookups(api: SupplierInviteApi): Lookups {
  const [lookups, setLookups] = useState<Lookups>({ kind: 'loading' });
  useEffect(() => {
    let live = true;
    const show = (next: Lookups) => {
      if (live) {
        setLookups(next);
      }
    };
    Promise.all([api.listRoles(ROLE_QUERY), api.listPlaces()]).then(
      ([roles, places]) => {
        show(
          roles.ok && places.ok
            ? {
                kind: 'ready',
                roles: roles.data.rows.map((row) => ({ value: row.id, label: row.name })),
                places: places.data,
              }
            : { kind: 'failed' },
        );
      },
      () => {
        show({ kind: 'failed' });
      },
    );
    return () => {
      live = false;
    };
  }, [api]);
  return lookups;
}

/** The fields the desk fills in, and the choices that change more than one of them. */
export function useInviteDraft(suppliers: readonly SupplierChoice[], timeZone: string) {
  const [draft, setDraft] = useState<InviteDraft>(() => emptyDraft(timeZone));
  const change = (patch: Partial<InviteDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
  };
  const prefix = (partyId: string) =>
    `${suppliers.find((item) => item.id === partyId)?.code ?? ''}.`;
  return {
    draft,
    change,
    reset: () => {
      setDraft(emptyDraft(timeZone));
    },
    /** The login starts as the supplier's code and a dot, until the desk has typed its own. */
    chooseSupplier: (partyId: string) => {
      const untouched = draft.loginId === '' || draft.loginId === prefix(draft.partyId);
      change({ partyId, ...(untouched ? { loginId: prefix(partyId) } : {}) });
    },
    chooseBranch: (branchId: string, checked: boolean) => {
      const branchIds = checked
        ? [...draft.branchIds, branchId]
        : draft.branchIds.filter((item) => item !== branchId);
      change({
        branchIds,
        defaultBranchId: branchIds.includes(draft.defaultBranchId) ? draft.defaultBranchId : '',
      });
    },
  };
}
