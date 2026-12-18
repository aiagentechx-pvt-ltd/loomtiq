import type { AuditField } from '@loomtiq/audit';
import { permissionKey } from '@loomtiq/auth';
import { issuePinSchema, issuedPinSchema, type IssuePinInput } from '@loomtiq/contracts';
import type { AppDatabase } from '@loomtiq/db';
import { executeCommand, type AuditedRow, type CommandDefinition } from '@loomtiq/write';
import { z } from 'zod';
import { pinsSave } from '../domain/permissions';
import { findUser } from '../infra/repository';
import {
  caller,
  fieldError,
  guard,
  invalid,
  mapIdentity,
  notFound,
  type AdminDeps,
  type AdminPrincipal,
} from './admin';
import type { FloorDirectory, IssuedFloorPin } from './identity';

const SAVE_PINS = permissionKey(pinsSave);

/**
 * The command as the write pipeline sees it. The wire body names the person `userId`, a client
 * scope key that the pipeline strips from every body, so inside the pipeline it travels as `personId`.
 */
const pinCommandSchema = z.object({
  commandId: z.string(),
  personId: z.uuid(),
  checkMethod: z.string(),
});
type PinCommandBody = z.infer<typeof pinCommandSchema>;

/** What the receipt keeps of an issue: who and when, never the PIN. */
const pinReceiptSchema = z.object({
  userId: z.uuid(),
  issuedAt: z.iso.datetime(),
  expiresAt: z.iso.datetime(),
});
type PinReceipt = z.infer<typeof pinReceiptSchema>;

/** What one issue made at IAM, kept outside the transaction to tell a repeat from the winner of a race. */
interface MadePin {
  temporaryPin?: string;
  /** Set after this call's own transaction commits. A PIN made but never committed lost a race on the command id. */
  committed?: boolean;
  /** Set once IAM has made a PIN, so a failure after that can be reported. */
  personId?: string;
}

/** The issue answer. The PIN is null when the command id was used before: it is shown once. */
export type IssuePinResult = PinReceipt & {
  temporaryPin: z.infer<typeof issuedPinSchema>['temporaryPin'] | null;
};

/**
 * Issues a temporary PIN for a person of the signed-in customer, after an identity check, and
 * replaces any PIN the person held. The receipt and the audit row keep who, how the identity was
 * checked and when, never the PIN, so a repeat of the same command returns the same record with a
 * null PIN and makes no second PIN. Two issues with different command ids both succeed: the later
 * PIN is the one that works.
 */
export async function issuePin(
  deps: AdminDeps,
  principal: AdminPrincipal,
  body: unknown,
): Promise<{ ['data']: IssuePinResult }> {
  guard(deps, principal, SAVE_PINS);
  const floor = requireFloor(deps);
  const parsed = issuePinSchema.safeParse(body);
  if (!parsed.success) {
    throw invalid(parsed.error.issues);
  }
  const made: MadePin = {};
  let stored: PinReceipt;
  try {
    stored = (
      await executeCommand(
        caller(deps, principal),
        issueCommand(floor, principal.loginId, made),
        pinCommandBody(parsed.data),
      )
    ).data;
  } catch (error) {
    reportOrphanPin(deps, made, error);
    throw error;
  }
  if (made.temporaryPin !== undefined && !made.committed) {
    // Another call with this command id committed first. IAM cannot undo a PIN, so the PIN that
    // works may be this one, which nobody was shown: the administrator issues a new one.
    deps.report?.(
      `Two calls issued a PIN for person ${stored.userId} with one command id. Only one was answered, so the person's PIN may not be the one shown. Issue a new PIN.`,
    );
    return { ['data']: { ...stored, temporaryPin: null } };
  }
  return { ['data']: { ...stored, temporaryPin: made.temporaryPin ?? null } };
}

/**
 * IAM commits on its own connection and cannot undo a PIN, so a failure after it leaves the person
 * with a PIN that has no audit row. Nobody was shown that PIN and the person must change it at first
 * use, so it is left and reported, with the person and the reason, never the PIN.
 */
function reportOrphanPin(deps: AdminDeps, made: MadePin, because: unknown): void {
  if (made.temporaryPin === undefined) {
    return;
  }
  const reason = because instanceof Error ? because.message : String(because);
  deps.report?.(
    `A PIN was issued for person ${made.personId ?? 'unknown'} but could not be saved (${reason}). It was never shown and has no audit row. Issue a new PIN.`,
  );
}

function pinCommandBody(input: IssuePinInput): PinCommandBody {
  return {
    commandId: input.commandId,
    personId: input.userId,
    checkMethod: input.identityCheck.method,
  };
}

/** Without the port no PIN route works: the same answer as a person that does not exist. */
function requireFloor(deps: AdminDeps): FloorDirectory {
  if (!deps.floor) {
    throw notFound();
  }
  return deps.floor;
}

function issueCommand(
  floor: FloorDirectory,
  loginId: string,
  made: MadePin,
): CommandDefinition<PinCommandBody, PinReceipt> {
  return {
    module: 'access',
    name: 'issue-floor-pin',
    permission: { kind: 'catalogue', key: SAVE_PINS },
    schema: pinCommandSchema,
    commandId: (input) => input.commandId,
    resultSchema: pinReceiptSchema,
    handle: async ({ auth, input, tx, stamp, afterCommit }) => {
      await requireStaffPerson(tx, input.personId);
      let issued: IssuedFloorPin;
      try {
        issued = await floor.issuePin({
          organizationId: auth.tenantId,
          userId: input.personId,
          issuedBy: loginId,
        });
      } catch (error) {
        throw mapIdentity(error);
      }
      made.temporaryPin = issued.temporaryPin;
      made.personId = input.personId;
      const issuedAt = stamp.at.toISOString();
      const expiresAt = issued.expiresAt.toISOString();
      afterCommit?.(() => {
        made.committed = true;
        return Promise.resolve();
      });
      return {
        result: { userId: input.personId, issuedAt, expiresAt },
        auditedRows: [
          issuedRow({ personId: input.personId, checkedBy: loginId, issuedAt, expiresAt }, input),
        ],
      };
    },
  };
}

/**
 * The person must be an active staff user of the caller's tenant: row-level security hides every
 * other tenant, and floor PINs are not for suppliers.
 */
async function requireStaffPerson(tx: AppDatabase, personId: string): Promise<void> {
  const person = await findUser(tx, personId);
  if (!person) {
    throw notFound();
  }
  if (!person.active) {
    throw fieldError('user', 'Reactivate the user before issuing a PIN.');
  }
  if (person.userKind === 'supplier') {
    throw fieldError('user', 'Floor PINs are for staff, not supplier users.');
  }
}

/** The audit row names the person, who checked, the check method and the time. The PIN is never audited. */
function issuedRow(
  issue: { personId: string; checkedBy: string; issuedAt: string; expiresAt: string },
  input: PinCommandBody,
): AuditedRow {
  const fields: AuditField[] = [
    { field: 'user_id', after: issue.personId },
    { field: 'checked_by', after: issue.checkedBy },
    { field: 'check_method', after: input.checkMethod },
    { field: 'checked_at', after: issue.issuedAt },
    { field: 'expires_at', after: issue.expiresAt },
  ];
  return {
    entity: 'pin_issue',
    entityId: issue.personId,
    action: 'insert',
    branchId: null,
    fields,
  };
}
