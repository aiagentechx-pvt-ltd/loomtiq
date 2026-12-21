import { randomInt } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { IamDatabase } from './db.js';
import { checkCredential, hashPassword } from './password-hash.js';
import { resolvePolicy } from './policy.js';
import { login, pinCredential } from './schema.js';

const MILLISECONDS_PER_HOUR = 60 * 60 * 1000;
const DECIMAL_BASE = 10;

export class PinError extends Error {
  constructor(
    readonly code: 'person-missing' | 'wrong-length',
    message: string,
  ) {
    super(message);
    this.name = 'PinError';
  }
}

export interface IssuePinInput {
  organizationId: string;
  userId: string;
  /** Who issued it, for the row's own record. The identity check and the audit are the caller's. */
  issuedBy: string;
}

export interface IssuedPin {
  /** Shown once to the caller. IAM keeps only its hash. */
  temporaryPin: string;
  expiresAt: Date;
}

export type PinState = 'none' | 'must-change' | 'set';

/** A random string of `length` digits. It is never derived from anything about the person. */
export function generatePin(length: number): string {
  let pin = '';
  for (let position = 0; position < length; position += 1) {
    pin += String(randomInt(DECIMAL_BASE));
  }
  return pin;
}

/** The PIN length the customer's policy asks for, read at the `mobile` level. */
async function pinLengthOf(db: IamDatabase, organizationId: string): Promise<number> {
  const { values } = await resolvePolicy(db, organizationId, 'mobile');
  return values.pin.length;
}

/**
 * Refuses a PIN that is not made of exactly the policy's number of digits. The first-time set
 * (IAM-F03) calls it before it stores anything.
 */
export async function assertPinLength(
  db: IamDatabase,
  input: { organizationId: string; pin: string },
): Promise<void> {
  const length = await pinLengthOf(db, input.organizationId);
  if (!new RegExp(`^\\d{${length}}$`).test(input.pin)) {
    throw new PinError('wrong-length', `The PIN must be ${length} digits.`);
  }
}

/**
 * Issues a temporary PIN and returns it once. It replaces the person's PIN, so the old one stops
 * working at once, and sets `must_change`. The person's login row is locked first, so two issues at
 * once run one after the other and the later one wins. Their sessions are not ended here: that needs
 * the auth instance, which the in-process caller holds (`revokeUser`).
 */
export async function issuePin(db: IamDatabase, input: IssuePinInput): Promise<IssuedPin> {
  const { values } = await resolvePolicy(db, input.organizationId, 'mobile');
  const temporaryPin = generatePin(values.pin.length);
  const hash = await hashPassword(temporaryPin);
  return db.transaction(async (tx) => {
    const [person] = await tx
      .select({ userId: login.userId })
      .from(login)
      .where(and(eq(login.organizationId, input.organizationId), eq(login.userId, input.userId)))
      .for('update');
    if (!person) {
      throw new PinError('person-missing', 'The person was not found.');
    }
    // Taken after the lock, so the expiry counts from the moment the PIN is stored.
    const issuedAt = new Date();
    const expiresAt = new Date(
      issuedAt.getTime() + values.password.temporaryHours * MILLISECONDS_PER_HOUR,
    );
    const row = {
      organizationId: input.organizationId,
      hash,
      mustChange: true,
      expiresAt,
      issuedAt,
      issuedBy: input.issuedBy,
    };
    await tx
      .insert(pinCredential)
      .values({ userId: input.userId, ...row })
      .onConflictDoUpdate({
        target: pinCredential.userId,
        set: row,
        setWhere: eq(pinCredential.organizationId, input.organizationId),
      });
    return { temporaryPin, expiresAt };
  });
}

/** `none` without a PIN, `must-change` for a temporary one, `set` for one the person chose. */
export async function readPinState(
  db: IamDatabase,
  input: { organizationId: string; userId: string },
): Promise<PinState> {
  const [row] = await db
    .select({ mustChange: pinCredential.mustChange })
    .from(pinCredential)
    .where(
      and(
        eq(pinCredential.organizationId, input.organizationId),
        eq(pinCredential.userId, input.userId),
      ),
    );
  if (!row) {
    return 'none';
  }
  return row.mustChange ? 'must-change' : 'set';
}

/**
 * Checks a typed PIN against a stored hash with the same scheme and the same timing rules as a
 * password. The throttle is the caller's (IAM-F01).
 */
export function verifyPinHash(input: {
  stored: string | null;
  pin: string;
  skip: boolean;
}): Promise<boolean> {
  return checkCredential({ stored: input.stored, password: input.pin, skip: input.skip });
}
