import { and, asc, desc, eq, gt, isNull, lte, or, type SQL } from 'drizzle-orm';
import type { IamDatabase } from './db.js';
import { isPolicyApplication } from './policy-values.js';
import { notice, organization } from './schema.js';

/** The longest notice, in characters. The contract and the screen use the same limit. */
export const NOTICE_TEXT_LIMIT = 500;

/** How many current notices the sign-in page and the public endpoint show. */
const CURRENT_NOTICES_SHOWN = 5;

export type NoticeState = 'current' | 'scheduled' | 'past' | 'all';

export class NoticeError extends Error {
  constructor(
    readonly code:
      'organisation-missing' | 'application-unknown' | 'text-invalid' | 'period-invalid',
    message: string,
  ) {
    super(message);
    this.name = 'NoticeError';
  }
}

export interface Notice {
  id: string;
  organizationId: string;
  /** An application id, or null for every application. */
  application: string | null;
  /** Plain text, stored as given. It is never interpreted as markup. */
  text: string;
  /** Inclusive. */
  validFrom: Date;
  /** Exclusive. Null has no end. */
  validTo: Date | null;
  version: number;
  createdAt: Date;
  createdBy: string;
  updatedAt: Date;
  updatedBy: string;
}

export interface NoticeFields {
  application: string | null;
  text: string;
  validFrom: Date;
  validTo: Date | null;
}

export interface CreateNoticeInput extends NoticeFields {
  organizationId: string;
  /** Who made the change, for the row's own record. The product audits it separately. */
  createdBy: string;
}

export interface SaveNoticeInput extends NoticeFields {
  organizationId: string;
  id: string;
  /** The version the caller read. */
  expectedVersion: number;
  updatedBy: string;
}

function check(fields: NoticeFields): void {
  if (fields.application !== null && !isPolicyApplication(fields.application)) {
    throw new NoticeError('application-unknown', 'This application is not known.');
  }
  if (fields.text.trim().length === 0 || fields.text.length > NOTICE_TEXT_LIMIT) {
    throw new NoticeError('text-invalid', `The text must be 1 to ${NOTICE_TEXT_LIMIT} characters.`);
  }
  if (
    Number.isNaN(fields.validFrom.getTime()) ||
    (fields.validTo !== null &&
      (Number.isNaN(fields.validTo.getTime()) || fields.validTo <= fields.validFrom))
  ) {
    throw new NoticeError('period-invalid', 'The end must be after the start.');
  }
}

/** The notices of one organisation in a state at `now`. Another organisation's rows are never read. */
export async function listNotices(
  db: IamDatabase,
  organizationId: string,
  state: NoticeState,
  now: Date = new Date(),
): Promise<Notice[]> {
  const started = lte(notice.validFrom, now);
  const open = or(isNull(notice.validTo), gt(notice.validTo, now));
  const filters: Record<NoticeState, SQL | undefined> = {
    current: and(started, open),
    scheduled: gt(notice.validFrom, now),
    // `validTo` is exclusive: a notice that ends exactly now is already past.
    past: and(started, lte(notice.validTo, now)),
    all: undefined,
  };
  return db
    .select()
    .from(notice)
    .where(and(eq(notice.organizationId, organizationId), filters[state]))
    .orderBy(desc(notice.validFrom), asc(notice.id));
}

/**
 * What the sign-in page shows: the notices of one organisation that are current at `now` and
 * apply to the application (its own, and those for every application), oldest first. Only the
 * last `CURRENT_NOTICES_SHOWN` to start are read: anyone can ask for them without signing in, and
 * old notices without an end must not hide a new one.
 */
export async function currentNotices(
  db: IamDatabase,
  organizationId: string,
  application: string,
  now: Date = new Date(),
): Promise<Notice[]> {
  const rows = await db
    .select()
    .from(notice)
    .where(
      and(
        eq(notice.organizationId, organizationId),
        or(isNull(notice.application), eq(notice.application, application)),
        lte(notice.validFrom, now),
        or(isNull(notice.validTo), gt(notice.validTo, now)),
      ),
    )
    .orderBy(desc(notice.validFrom), desc(notice.id))
    .limit(CURRENT_NOTICES_SHOWN);
  return rows.reverse();
}

export async function readNotice(
  db: IamDatabase,
  organizationId: string,
  id: string,
): Promise<Notice | null> {
  const [row] = await db
    .select()
    .from(notice)
    .where(and(eq(notice.organizationId, organizationId), eq(notice.id, id)));
  return row ?? null;
}

export async function createNotice(db: IamDatabase, input: CreateNoticeInput): Promise<Notice> {
  check(input);
  const [owner] = await db
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.id, input.organizationId));
  if (!owner) {
    throw new NoticeError('organisation-missing', 'The organisation was not found.');
  }
  const now = new Date();
  const [row] = await db
    .insert(notice)
    .values({
      organizationId: input.organizationId,
      application: input.application,
      text: input.text,
      validFrom: input.validFrom,
      validTo: input.validTo,
      version: 1,
      createdAt: now,
      createdBy: input.createdBy,
      updatedAt: now,
      updatedBy: input.createdBy,
    })
    .returning();
  if (!row) {
    throw new Error('The notice was not saved.');
  }
  return row;
}

/**
 * Changes one notice and returns it, or `'conflict'` when it is not at `expectedVersion` or does
 * not belong to the organisation. The version check and the write are one statement.
 */
export async function saveNotice(
  db: IamDatabase,
  input: SaveNoticeInput,
): Promise<Notice | 'conflict'> {
  check(input);
  const [row] = await db
    .update(notice)
    .set({
      application: input.application,
      text: input.text,
      validFrom: input.validFrom,
      validTo: input.validTo,
      version: input.expectedVersion + 1,
      updatedAt: new Date(),
      updatedBy: input.updatedBy,
    })
    .where(
      and(
        eq(notice.organizationId, input.organizationId),
        eq(notice.id, input.id),
        eq(notice.version, input.expectedVersion),
      ),
    )
    .returning();
  return row ?? 'conflict';
}
