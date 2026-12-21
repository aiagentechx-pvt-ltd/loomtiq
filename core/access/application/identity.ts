import type { PinState } from '@loomtiq/contracts';

/** The support desk's record of how it checked who is asking, before it issues a password. */
export interface IdentityCheckRecord {
  checkedBy: string;
  method: string;
  checkedAt: Date;
}

/** A temporary password. It is shown once to the caller and never stored in a readable form. */
export interface IssuedTemporaryPassword {
  temporaryPassword: string;
  expiresAt: Date;
}

export interface CreateLoginInput {
  organizationId: string;
  /** The employee code. The same code on another customer is another user. */
  loginId: string;
  name: string;
  identityCheck: IdentityCheckRecord;
}

export interface IssueTemporaryPasswordInput {
  userId: string;
  identityCheck: IdentityCheckRecord;
}

export interface UpdateLoginInput {
  userId: string;
  name: string;
}

/** One level of the sign-in and session policy, with what applies at it. */
export interface PolicyLevelData {
  /** The same id before and after the level's first save. */
  id: string;
  /** The version of the override row at this level: 0 until it is first saved. */
  version: number;
  updatedAt: Date;
  updatedBy: string;
  /** What this level overrides, by dotted name. */
  overrides: Record<string, number | boolean>;
  /** The effective value of every policy value at this level, and the level it comes from. */
  values: Record<
    string,
    { value: number | boolean; source: 'application' | 'customer' | 'default' }
  >;
}

export interface SavePolicyInput {
  organizationId: string;
  /** An application id, or null for the customer level. */
  application: string | null;
  /** A value sets the override. `null` removes it, so the level above applies again. */
  patch: Record<string, number | boolean | null>;
  /** The version the caller read: 0 for a level never saved. */
  expectedVersion: number;
  /** The employee code of the person who made the change. */
  updatedBy: string;
}

/** A sign-in notice as IAM holds it. `validFrom` is inclusive and `validTo` exclusive. */
export interface NoticeRecord {
  id: string;
  /** An application id, or null for every application. */
  application: string | null;
  text: string;
  validFrom: Date;
  validTo: Date | null;
  version: number;
  updatedAt: Date;
  updatedBy: string;
}

export interface NoticeFieldsInput {
  application: string | null;
  text: string;
  validFrom: Date;
  validTo: Date | null;
}

export interface CreateNoticeRecordInput extends NoticeFieldsInput {
  organizationId: string;
  /** The employee code of the person who made the change. */
  createdBy: string;
}

export interface SaveNoticeRecordInput extends NoticeFieldsInput {
  organizationId: string;
  id: string;
  /** The version the caller read. */
  expectedVersion: number;
  updatedBy: string;
}

/** The password change of a signed-in person. */
export interface ChangePasswordRequest {
  userId: string;
  currentPassword: string;
  newPassword: string;
  /**
   * The refresh token of the session making the request. IAM keeps that sign-in and ends every
   * other one. Null when the caller has no session of its own: all of them end.
   */
  keepRefreshToken: string | null;
  /** Where the request came from, so a wrong current password counts against the throttle. */
  client: { ip: string; userAgent: string | null };
}

/** The password check of a person whose session is locked. */
export interface UnlockCheckRequest {
  /** The organisation of the caller's session. A user of another organisation never matches. */
  organizationId: string;
  userId: string;
  password: string;
  /** Where the request came from, so a wrong password counts against the sign-in throttle. */
  client: { ip: string; userAgent: string | null };
}

/**
 * `wrong` covers a wrong password, a throttled attempt and a disabled login alike. `busy` means
 * too many password checks were running and nothing was checked.
 */
export type UnlockCheckResult = 'ok' | 'wrong' | 'busy';

/** One sign-in attempt IAM recorded, waiting to be written to the security audit log. */
export interface SignInEventData {
  /** Stable: the audit entry is keyed on it, so a second delivery writes nothing. */
  id: string;
  organizationId: string;
  at: Date;
  outcome: 'success' | 'failure' | 'throttled';
  /** Why a failure failed, for the audit log. Null for a success. */
  category: string | null;
  /** The IAM user, which is also the access user's id. Null for a code that does not exist. */
  userId: string | null;
  ip: string;
  userAgent: string | null;
  /** The floor device the attempt came from. Absent or null for a sign-in that is not from a device. */
  deviceId?: string | null;
}

/** The sign-ins to end: the refresh tokens as the product's sessions held them. */
export interface EndSignInsRequest {
  /** The organisation of the caller's session. A user of another organisation has none. */
  organizationId: string;
  userId: string;
  refreshTokens: readonly string[];
}

/** The sign-ins of a person other than the one making the request. */
export interface OtherSessionsRequest {
  /** The organisation of the caller's session. A user of another organisation has none. */
  organizationId: string;
  userId: string;
  /** The refresh token of the session making the request, which stays. Null keeps none. */
  keepRefreshToken: string | null;
  /**
   * The refresh tokens the user's other browser sessions hold. Those sessions are counted here, in
   * the product, so IAM leaves their tokens out of its count. It still ends them.
   */
  browserRefreshTokens: readonly string[];
}

/** IAM stays behind this port. The access module does not import Better Auth. */
export interface IdentityDirectory {
  createLogin(input: CreateLoginInput): Promise<{ userId: string } & IssuedTemporaryPassword>;
  /** Replaces the password with a new temporary one (a reset) and ends the user's sessions. */
  issueTemporaryPassword(input: IssueTemporaryPasswordInput): Promise<IssuedTemporaryPassword>;
  updateLogin(input: UpdateLoginInput): Promise<void>;
  /** Removes a login that was created a moment ago and never used, when the user row could not be saved. */
  discardLogin(userId: string): Promise<void>;
  revokeSessions(userId: string): Promise<void>;
  /** Ends the person's access at IAM: sign-in refuses the login, and its sessions and tokens are revoked. Safe to repeat. */
  disableLogin(userId: string): Promise<void>;
  /** Lets a disabled login sign in again. Safe to repeat. */
  enableLogin(userId: string): Promise<void>;
  /** The IAM user of a login ID (an employee code, any case) in one organisation, or null. */
  findLoginUserId(input: { organizationId: string; loginId: string }): Promise<string | null>;
  /** The sign-in and session policy at the customer level, or at one application, for one organisation. */
  readPolicy(input: {
    organizationId: string;
    application: string | null;
  }): Promise<PolicyLevelData>;
  /**
   * Changes one level. The version is checked and the write made as one step in IAM: a stale
   * version, or a first save another caller made first, returns `'conflict'` and writes nothing.
   */
  savePolicy(input: SavePolicyInput): Promise<PolicyLevelData | 'conflict'>;
  /** One organisation's sign-in notices in a state (`current`, `scheduled`, `past` or `all`) at this moment. */
  listNotices(input: {
    organizationId: string;
    state: 'current' | 'scheduled' | 'past' | 'all';
  }): Promise<NoticeRecord[]>;
  /** One notice of the organisation, or null. Another organisation's notice is never returned. */
  readNotice(input: { organizationId: string; id: string }): Promise<NoticeRecord | null>;
  createNotice(input: CreateNoticeRecordInput): Promise<NoticeRecord>;
  /** The version check and the write are one step in IAM: a stale version returns `'conflict'` and writes nothing. */
  saveNotice(input: SaveNoticeRecordInput): Promise<NoticeRecord | 'conflict'>;
  /**
   * Changes the signed-in person's password after checking the current one, the policy's rules and
   * its history, and ends their other sessions. Throws `PasswordChangeRefusedError` when it refuses.
   */
  changePassword(input: ChangePasswordRequest): Promise<void>;
  /**
   * Re-checks a signed-in person's password to unlock their session. It is a sign-in check: the
   * attempt is recorded before the password is checked and settled on every exit, the cost is the
   * same for every outcome, and a throttled attempt is not checked.
   */
  checkUnlockPassword(input: UnlockCheckRequest): Promise<UnlockCheckResult>;
  /**
   * Claims the oldest sign-in events of these organisations that IAM has not delivered, at most
   * `limit`. A claimed event is not offered again for a minute, so replicas never get the same one;
   * one that is never acknowledged is offered again, up to a limit, and then left alone.
   */
  takeSignInEvents(limit: number, organizationIds: readonly string[]): Promise<SignInEventData[]>;
  /** When the person last changed their password: the newest entry in IAM's password history, or null. */
  readPasswordChangedAt(input: { organizationId: string; userId: string }): Promise<Date | null>;
  /** How many live sign-ins `endOtherSessions` would end, outside the product's browser sessions. */
  countOtherSessions(input: OtherSessionsRequest): Promise<number>;
  /**
   * Ends every session and refresh token of the person except the kept one, as a password change
   * does. Returns the ids of the live refresh tokens it ended that no browser session held.
   */
  endOtherSessions(input: OtherSessionsRequest): Promise<{ endedRefreshTokenIds: string[] }>;
  /** Ends these refresh tokens of the person, and the access tokens issued from them. Sessions stay. */
  endSignIns(input: EndSignInsRequest): Promise<void>;
  /** Tells IAM these events are in the audit log. Safe to repeat. An empty list only lets IAM remove old rows. */
  acknowledgeSignInEvents(ids: readonly string[]): Promise<void>;
}

/** A floor device as IAM keeps it. The credential is not part of it. */
export interface FloorDeviceRecord {
  id: string;
  branchId: string;
  locationLabel: string | null;
  state: 'active' | 'revoked';
  enrolledAt: Date;
  revokedAt: Date | null;
  lastSeenAt: Date | null;
  version: number;
  updatedAt: Date;
  updatedBy: string;
}

/** A device at enrolment. The credential is shown once and never stored in a readable form. */
export interface EnrolledFloorDevice extends FloorDeviceRecord {
  deviceCredential: string;
}

/** What `FloorDirectory.revokeDevice` found: the device revoked, a newer version than expected, or no such device. */
export type RevokeDeviceOutcome =
  | { status: 'revoked'; device: FloorDeviceRecord }
  | { status: 'stale'; current: FloorDeviceRecord }
  | { status: 'not-found' };

/** A person's floor badge. The QR payload is shown once. */
export interface IssuedFloorBadge {
  badgeId: string;
  userId: string;
  issuedAt: Date;
  expiresAt: Date | null;
  qrPayload: string;
}

/** A temporary PIN. It is shown once to the caller and never stored in a readable form. */
export interface IssuedFloorPin {
  temporaryPin: string;
  expiresAt: Date;
}

/**
 * Floor sign-in at IAM: devices, badges and PINs. A separate optional port, so a directory that
 * knows nothing of the floor still compiles. The organisation is always the caller's tenant.
 */
export interface FloorDirectory {
  enrolDevice(input: {
    organizationId: string;
    branchId: string;
    locationLabel: string | null;
    enrolledBy: string;
  }): Promise<EnrolledFloorDevice>;
  listDevices(input: {
    organizationId: string;
    state: 'active' | 'revoked' | 'all';
  }): Promise<FloorDeviceRecord[]>;
  /** The version check and the revoke are one step in IAM. */
  revokeDevice(input: {
    organizationId: string;
    id: string;
    expectedVersion: number;
    revokedBy: string;
  }): Promise<RevokeDeviceOutcome>;
  /** The badge the person holds now, without its QR text, or null when they hold none. */
  readBadge(input: {
    organizationId: string;
    userId: string;
  }): Promise<{ badgeId: string; issuedAt: Date; expiresAt: Date | null } | null>;
  /** Issues a badge, or replaces the one the person holds. */
  issueBadge(input: {
    organizationId: string;
    userId: string;
    issuedBy: string;
  }): Promise<IssuedFloorBadge>;
  /**
   * Revokes that badge only if it is still the one its person holds: `not-live` when it was
   * revoked, expired or replaced already. Safe to repeat.
   */
  revokeBadge(input: {
    organizationId: string;
    badgeId: string;
    revokedBy: string;
  }): Promise<'revoked' | 'not-live'>;
  /**
   * Issues a temporary PIN, replacing any PIN the person holds; the person must set their own at
   * the next floor sign-in.
   */
  issuePin(input: {
    organizationId: string;
    userId: string;
    issuedBy: string;
  }): Promise<IssuedFloorPin>;
  /** Where the person's PIN stands: none, a temporary one to change at the next floor sign-in, or their own. */
  readPinState(input: { organizationId: string; userId: string }): Promise<PinState>;
}

/**
 * IAM refused a password change. `busy` means too many password checks were running: try again. `current-password` says only that the current password was not
 * accepted (a wrong one and a throttled attempt look the same). `rules` lists every rule not met.
 */
export class PasswordChangeRefusedError extends Error {
  constructor(
    readonly reason: 'current-password' | 'rules' | 'busy',
    message: string,
    readonly rules: readonly { rule: string; message: string }[] = [],
  ) {
    super(message);
    this.name = 'PasswordChangeRefusedError';
  }
}

export class IdentityDirectoryError extends Error {
  constructor(
    readonly field:
      | 'employeeCode'
      | 'organizationId'
      | 'identityCheck'
      | 'user'
      | 'application'
      | 'values'
      | 'text'
      | 'validTo',
    message: string,
    /** One message per value the refusal is about. Without them, `field` carries the message. */
    readonly valueIssues: readonly { field: string; message: string }[] = [],
  ) {
    super(message);
    this.name = 'IdentityDirectoryError';
  }
}
