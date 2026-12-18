import { listRecordHistory } from '@loomtiq/audit';
import {
  executeWrite,
  type VersionedRecord,
  type WriteCaller,
  type WriteCommand,
} from '@loomtiq/write';
import { z } from 'zod';
import { signInEventEdit } from '../domain/permissions';
import { permissionKey } from '@loomtiq/auth';
import type { SignInEventData } from './identity';

const SIGN_IN_EVENT = permissionKey(signInEventEdit);

/** The body of the write. `userId` is a key the write pipeline strips from a client body, so the person is `subject`. */
const signInEventSchema = z.object({
  eventId: z.uuid(),
  outcome: z.enum(['success', 'failure', 'throttled']),
  category: z.string().max(60).nullable(),
  subject: z.uuid().nullable(),
  ip: z.string().max(64),
  userAgent: z.string().max(400).nullable(),
  deviceId: z.uuid().nullable(),
});

type SignInEventInput = z.infer<typeof signInEventSchema>;

interface SignInEventRecord extends VersionedRecord {
  input: SignInEventInput;
}

/** Raised inside the write to roll it back: the event is already in the audit log. */
class AlreadyRecorded extends Error {}

function entityOf(outcome: SignInEventInput['outcome']): 'sign_in' | 'failed_sign_in' {
  return outcome === 'success' ? 'sign_in' : 'failed_sign_in';
}

/**
 * Writes one sign-in event IAM recorded to the security audit log: `login` for a
 * success, `failed-login` for anything else, with the category. An event whose user is unknown
 * names no employee. The audit entry is keyed on the IAM event id, so delivering an event twice
 * writes it once. The caller is a system caller for the event's tenant, holding only
 * `access.sign-in-event.edit`.
 */
export async function recordSignInEvent(
  caller: WriteCaller,
  event: SignInEventData,
): Promise<'written' | 'already-written'> {
  const input: SignInEventInput = {
    eventId: event.id,
    outcome: event.outcome,
    category: event.outcome === 'success' ? null : (event.category ?? event.outcome),
    subject: event.userId,
    ip: event.ip,
    userAgent: event.userAgent,
    deviceId: event.deviceId ?? null,
  };
  try {
    await executeWrite(caller, signInEventCommand(), input);
    return 'written';
  } catch (error) {
    if (error instanceof AlreadyRecorded) {
      return 'already-written';
    }
    throw error;
  }
}

function signInEventCommand(): WriteCommand<SignInEventInput, SignInEventRecord> {
  return {
    module: 'access',
    entity: 'sign_in_event',
    permission: { kind: 'catalogue', key: SIGN_IN_EVENT },
    schema: signInEventSchema,
    expectedVersion: () => null,
    load: () => Promise.resolve(null),
    write: async (session) => {
      const input = session.input;
      const earlier = await listRecordHistory(
        session.tx,
        { module: 'access', entity: entityOf(input.outcome), entityId: input.eventId, limit: 1 },
        [],
      );
      if (earlier.items.length > 0) {
        throw new AlreadyRecorded();
      }
      return {
        id: input.eventId,
        version: 1,
        updatedAt: session.stamp.at,
        updatedBy: session.actor.label,
        input,
      };
    },
    auditedRows: (_session, record) => [
      {
        entity: entityOf(record.input.outcome),
        entityId: record.id,
        action: 'insert',
        branchId: null,
        fields: [
          ...(record.input.subject === null
            ? []
            : [{ field: 'user_id', after: record.input.subject }]),
          ...(record.input.category === null
            ? []
            : [{ field: 'category', after: record.input.category }]),
          { field: 'client_ip', after: record.input.ip },
          ...(record.input.userAgent === null
            ? []
            : [{ field: 'user_agent', after: record.input.userAgent }]),
          ...(record.input.deviceId === null
            ? []
            : [{ field: 'device_id', after: record.input.deviceId }]),
        ],
      },
    ],
    toData: () => null,
  };
}
