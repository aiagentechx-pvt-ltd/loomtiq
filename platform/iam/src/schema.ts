// Better Auth tables in the iam schema. Ids use defaultRandom() so this
// file stays free of raw SQL. member.user_id is unique: one organisation per user.
import {
  pgSchema,
  text,
  timestamp,
  boolean,
  integer,
  uuid,
  jsonb,
  index,
  uniqueIndex,
  unique,
  check,
  primaryKey,
} from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

export const iamSchema = pgSchema('iam');

export const user = iamSchema.table('user', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').default(false).notNull(),
  image: text('image'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at')
    .defaultNow()
    .$onUpdate(() => /* @__PURE__ */ new Date())
    .notNull(),
});

export const session = iamSchema.table(
  'session',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    expiresAt: timestamp('expires_at').notNull(),
    token: text('token').notNull().unique(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    activeOrganizationId: text('active_organization_id'),
    // The "Keep me logged in" choice made at the sign-in that created this session.
    keepSignedIn: boolean('keep_signed_in').default(false).notNull(),
    // The floor device the sign-in was made on; null for a browser sign-in.
    deviceId: uuid('device_id'),
    // When the person last did something on that device: the sign-in, then what the app reports. Read
    // for a floor session only. The default gives a session that was open before this column a full idle time.
    lastActiveAt: timestamp('last_active_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index('session_userId_idx').on(table.userId),
    index('session_deviceId_idx').on(table.deviceId),
  ],
);

export const account = iamSchema.table(
  'account',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    accountId: text('account_id').notNull(),
    providerId: text('provider_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    accessToken: text('access_token'),
    refreshToken: text('refresh_token'),
    idToken: text('id_token'),
    accessTokenExpiresAt: timestamp('access_token_expires_at'),
    refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
    scope: text('scope'),
    password: text('password'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index('account_userId_idx').on(table.userId)],
);

export const verification = iamSchema.table(
  'verification',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    identifier: text('identifier').notNull(),
    value: text('value').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at')
      .defaultNow()
      .$onUpdate(() => /* @__PURE__ */ new Date())
      .notNull(),
  },
  (table) => [index('verification_identifier_idx').on(table.identifier)],
);

export const jwks = iamSchema.table('jwks', {
  id: uuid('id').defaultRandom().primaryKey(),
  publicKey: text('public_key').notNull(),
  privateKey: text('private_key').notNull(),
  createdAt: timestamp('created_at').notNull(),
  expiresAt: timestamp('expires_at'),
  alg: text('alg'),
  crv: text('crv'),
});

export const organization = iamSchema.table(
  'organization',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    logo: text('logo'),
    createdAt: timestamp('created_at').notNull(),
    metadata: text('metadata'),
  },
  (table) => [uniqueIndex('organization_slug_uidx').on(table.slug)],
);

export const member = iamSchema.table(
  'member',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    role: text('role').default('member').notNull(),
    createdAt: timestamp('created_at').notNull(),
  },
  (table) => [
    index('member_organizationId_idx').on(table.organizationId),
    index('member_userId_idx').on(table.userId),
    uniqueIndex('member_user_id_unique').on(table.userId),
  ],
);

/** One or more host names per customer. Stored lower case, without a port. */
export const organizationHost = iamSchema.table(
  'organization_host',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    host: text('host').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('organization_host_host_uidx').on(table.host),
    index('organization_host_organizationId_idx').on(table.organizationId),
  ],
);

/**
 * The login ID of a user: the employee code, unique within the customer. Better Auth's
 * own `user.email` holds a placeholder, because that column is required and global.
 * The temporary-password state sits here; the hash itself stays in `account.password`.
 */
export const login = iamSchema.table(
  'login',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    loginId: text('login_id').notNull(),
    loginKey: text('login_key').notNull(),
    mustChange: boolean('must_change').default(false).notNull(),
    temporaryExpiresAt: timestamp('temporary_expires_at', { withTimezone: true }),
    temporaryConsumedAt: timestamp('temporary_consumed_at', { withTimezone: true }),
    /** Set when the person's access has ended. Sign-in refuses a disabled login after the password is verified. */
    disabledAt: timestamp('disabled_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex('login_organization_key_uidx').on(table.organizationId, table.loginKey)],
);

/**
 * Sign-in and session policy overrides. One row per customer and application; a null
 * `application` is the customer level. `overrides` holds only the values set at that level, keyed
 * by dotted name (`password.minLength`): a value absent here falls through to the level above.
 * The id is derived from the organisation and application, so a level has the same id before and
 * after its first save. Every query filters on `organization_id`: this schema has no row-level security.
 */
export const policy = iamSchema.table(
  'policy',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    application: text('application'),
    overrides: jsonb('overrides').$type<Record<string, number | boolean>>().notNull(),
    version: integer('version').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: text('updated_by').notNull(),
  },
  (table) => [
    unique('policy_organization_application_uidx')
      .on(table.organizationId, table.application)
      .nullsNotDistinct(),
  ],
);

/**
 * Sign-in notices: plain text shown on the sign-in page, per customer and optionally per
 * application (a null `application` is every application). A notice runs from `valid_from`
 * (inclusive) to `valid_to` (exclusive), and a null `valid_to` has no end. Notices are never
 * deleted: ending one sets `valid_to`. Every query filters on `organization_id`: this schema has
 * no row-level security.
 */
export const notice = iamSchema.table(
  'notice',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    application: text('application'),
    text: text('text').notNull(),
    validFrom: timestamp('valid_from', { withTimezone: true }).notNull(),
    validTo: timestamp('valid_to', { withTimezone: true }),
    version: integer('version').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    createdBy: text('created_by').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
    updatedBy: text('updated_by').notNull(),
  },
  (table) => [index('notice_organization_idx').on(table.organizationId, table.validFrom)],
);

/**
 * Floor devices: one row per enrolled device, for one customer and one branch. `branch_id` has no
 * foreign key because the product owns branches. Only the SHA-256 hash of the credential is kept.
 * A device is never deleted: revoking sets `revoked_at`. Every query filters on `organization_id`
 * except the credential lookup, which the unique hash makes safe. This schema has no row-level security.
 */
export const floorDevice = iamSchema.table(
  'floor_device',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    branchId: uuid('branch_id').notNull(),
    locationLabel: text('location_label'),
    credentialHash: text('credential_hash').notNull(),
    enrolledAt: timestamp('enrolled_at', { withTimezone: true }).defaultNow().notNull(),
    enrolledBy: text('enrolled_by').notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedBy: text('revoked_by'),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    version: integer('version').notNull(),
  },
  (table) => [
    index('floor_device_organization_idx').on(table.organizationId, table.revokedAt),
    uniqueIndex('floor_device_credential_hash_idx').on(table.credentialHash),
  ],
);

/**
 * A person's floor badge. Only the SHA-256 of the QR text is stored. The partial unique index
 * allows one badge per person that has not been revoked; an expired one still holds the place until
 * it is replaced. A badge is never deleted. Every query filters on `organization_id` except the
 * revoke inside `issueBadge`, which clears all of the person's rows because the per-user unique index
 * needs that. This schema has no row-level security.
 */
export const badge = iamSchema.table(
  'badge',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull(),
    issuedAt: timestamp('issued_at', { withTimezone: true }).defaultNow().notNull(),
    issuedBy: text('issued_by').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedBy: text('revoked_by'),
  },
  (table) => [
    uniqueIndex('badge_token_hash_idx').on(table.tokenHash),
    uniqueIndex('badge_one_active_per_user_idx')
      .on(table.userId)
      .where(sql`"revoked_at" is null`),
    index('badge_organization_user_idx').on(table.organizationId, table.userId),
  ],
);

/**
 * Who signed in on a floor device, one row per device and person, with the time of the latest
 * sign-in. It holds no role and no credential. It is not the session table: sessions are deleted at
 * sign-out. Every query filters on the device's `organization_id`, through `floor_device`. This
 * schema has no row-level security.
 */
export const floorRecent = iamSchema.table(
  'floor_recent',
  {
    deviceId: uuid('device_id')
      .notNull()
      .references(() => floorDevice.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    lastSignedInAt: timestamp('last_signed_in_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.deviceId, table.userId] }),
    index('floor_recent_device_last_idx').on(table.deviceId, table.lastSignedInAt),
  ],
);

/**
 * A person's floor PIN: one row per person, replaced when a new one is issued. Only the scrypt hash
 * is stored (the same scheme as passwords). `must_change` is set by an issue and cleared when the
 * person sets their own PIN; `expires_at` bounds a temporary one. Every query filters on
 * `organization_id`. This schema has no row-level security.
 */
export const pinCredential = iamSchema.table(
  'pin_credential',
  {
    userId: uuid('user_id')
      .primaryKey()
      .references(() => user.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    hash: text('hash').notNull(),
    mustChange: boolean('must_change').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    issuedAt: timestamp('issued_at', { withTimezone: true }).notNull(),
    issuedBy: text('issued_by').notNull(),
  },
  (table) => [index('pin_credential_organization_idx').on(table.organizationId)],
);

/**
 * The hashes a person used before, newest last, so a password cannot come back within
 * `password.historyCount` changes. Hashes only. Every query filters on `user_id` and `organization_id`.
 */
export const passwordHistory = iamSchema.table(
  'password_history',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    hash: text('hash').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  (table) => [index('password_history_user_idx').on(table.userId, table.createdAt)],
);

/**
 * One row per sign-in attempt: the counter the throttle reads, and the outbox the product drains
 * into its security audit log (`delivered_at` is null until it has). `outcome` is `success`,
 * `failure` or `throttled`; only `failure` counts towards the throttle. `account_key` is a keyed digest
 * of the code as typed, so an unknown code is counted like a known one and a password typed into
 * the code field is never kept. `organization_id` is null when the host matched no customer:
 * such a row throttles by `ip` only and is never delivered.
 */
export const signInAttempt = iamSchema.table(
  'sign_in_attempt',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id').references(() => organization.id, {
      onDelete: 'cascade',
    }),
    accountKey: text('account_key').notNull(),
    ip: text('ip').notNull(),
    userAgent: text('user_agent'),
    /** The floor device the attempt came from, or null for a browser. */
    deviceId: uuid('device_id'),
    userId: uuid('user_id').references(() => user.id, { onDelete: 'set null' }),
    outcome: text('outcome').notNull(),
    category: text('category'),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    /** A reader that took the event holds it until this time. */
    claimedUntil: timestamp('claimed_until', { withTimezone: true }),
    deliveryAttempts: integer('delivery_attempts').default(0).notNull(),
  },
  (table) => [
    index('sign_in_attempt_account_idx').on(
      table.organizationId,
      table.accountKey,
      table.occurredAt,
    ),
    index('sign_in_attempt_customer_idx').on(table.organizationId, table.outcome, table.occurredAt),
    index('sign_in_attempt_ip_idx').on(table.ip, table.occurredAt),
    index('sign_in_attempt_outbox_idx').on(table.deliveredAt, table.occurredAt),
    index('sign_in_attempt_occurred_idx').on(table.occurredAt),
    check('sign_in_attempt_outcome', sql`${table.outcome} in ('success', 'failure', 'throttled')`),
  ],
);

export const invitation = iamSchema.table(
  'invitation',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    organizationId: uuid('organization_id')
      .notNull()
      .references(() => organization.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    role: text('role'),
    status: text('status').default('pending').notNull(),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    inviterId: uuid('inviter_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
  },
  (table) => [
    index('invitation_organizationId_idx').on(table.organizationId),
    index('invitation_email_idx').on(table.email),
  ],
);

export const oauthClient = iamSchema.table(
  'oauth_client',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: text('client_id').notNull().unique(),
    clientSecret: text('client_secret'),
    clientDiscoveryId: text('client_discovery_id'),
    disabled: boolean('disabled').default(false),
    skipConsent: boolean('skip_consent'),
    enableEndSession: boolean('enable_end_session'),
    subjectType: text('subject_type'),
    scopes: text('scopes').array(),
    clientCredentialsScopes: text('client_credentials_scopes').array().default([]),
    userId: uuid('user_id').references(() => user.id, { onDelete: 'cascade' }),
    createdAt: timestamp('created_at'),
    updatedAt: timestamp('updated_at'),
    name: text('name'),
    uri: text('uri'),
    icon: text('icon'),
    contacts: text('contacts').array(),
    tos: text('tos'),
    policy: text('policy'),
    softwareId: text('software_id'),
    softwareVersion: text('software_version'),
    softwareStatement: text('software_statement'),
    redirectUris: text('redirect_uris').array().notNull(),
    postLogoutRedirectUris: text('post_logout_redirect_uris').array(),
    backchannelLogoutUri: text('backchannel_logout_uri'),
    backchannelLogoutSessionRequired: boolean('backchannel_logout_session_required'),
    tokenEndpointAuthMethod: text('token_endpoint_auth_method'),
    applicationType: text('application_type'),
    jwks: text('jwks'),
    jwksUri: text('jwks_uri'),
    grantTypes: text('grant_types').array(),
    responseTypes: text('response_types').array(),
    requirePKCE: boolean('require_pkce'),
    dpopBoundAccessTokens: boolean('dpop_bound_access_tokens').default(false),
    referenceId: text('reference_id'),
    metadata: jsonb('metadata'),
  },
  (table) => [index('oauthClient_userId_idx').on(table.userId)],
);

export const oauthResource = iamSchema.table('oauth_resource', {
  id: uuid('id').defaultRandom().primaryKey(),
  identifier: text('identifier').notNull().unique(),
  name: text('name').notNull(),
  accessTokenTtl: integer('access_token_ttl'),
  refreshTokenTtl: integer('refresh_token_ttl'),
  signingAlgorithm: text('signing_algorithm'),
  signingKeyId: text('signing_key_id'),
  allowedScopes: text('allowed_scopes').array(),
  customClaims: jsonb('custom_claims'),
  dpopBoundAccessTokensRequired: boolean('dpop_bound_access_tokens_required').default(false),
  disabled: boolean('disabled').default(false),
  createdAt: timestamp('created_at'),
  updatedAt: timestamp('updated_at'),
  policyVersion: integer('policy_version').default(1),
  metadata: jsonb('metadata'),
});

export const oauthClientResource = iamSchema.table(
  'oauth_client_resource',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: text('client_id')
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    resourceId: text('resource_id')
      .notNull()
      .references(() => oauthResource.identifier, { onDelete: 'cascade' }),
    metadata: jsonb('metadata'),
    createdAt: timestamp('created_at'),
  },
  (table) => [
    uniqueIndex('oauthClientResource_clientId_resourceId_uidx').on(
      table.clientId,
      table.resourceId,
    ),
    index('oauthClientResource_clientId_idx').on(table.clientId),
    index('oauthClientResource_resourceId_idx').on(table.resourceId),
  ],
);

export const oauthRefreshToken = iamSchema.table(
  'oauth_refresh_token',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    token: text('token').notNull().unique(),
    clientId: text('client_id')
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    sessionId: uuid('session_id').references(() => session.id, {
      onDelete: 'set null',
    }),
    userId: uuid('user_id')
      .notNull()
      .references(() => user.id, { onDelete: 'cascade' }),
    referenceId: text('reference_id'),
    authorizationCodeId: text('authorization_code_id'),
    resources: text('resources').array(),
    requestedUserInfoClaims: text('requested_user_info_claims').array(),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at'),
    revoked: timestamp('revoked'),
    rotatedAt: timestamp('rotated_at'),
    rotationReplayResponse: text('rotation_replay_response'),
    rotationReplayExpiresAt: timestamp('rotation_replay_expires_at'),
    authTime: timestamp('auth_time'),
    confirmation: jsonb('confirmation'),
    scopes: text('scopes').array().notNull(),
  },
  (table) => [
    index('oauthRefreshToken_clientId_idx').on(table.clientId),
    index('oauthRefreshToken_sessionId_idx').on(table.sessionId),
    index('oauthRefreshToken_userId_idx').on(table.userId),
    index('oauthRefreshToken_authorizationCodeId_idx').on(table.authorizationCodeId),
  ],
);

export const oauthAccessToken = iamSchema.table(
  'oauth_access_token',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    token: text('token').unique(),
    clientId: text('client_id')
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    sessionId: uuid('session_id').references(() => session.id, {
      onDelete: 'set null',
    }),
    userId: uuid('user_id').references(() => user.id, { onDelete: 'cascade' }),
    referenceId: text('reference_id'),
    authorizationCodeId: text('authorization_code_id'),
    resources: text('resources').array(),
    requestedUserInfoClaims: text('requested_user_info_claims').array(),
    refreshId: uuid('refresh_id').references(() => oauthRefreshToken.id, {
      onDelete: 'cascade',
    }),
    expiresAt: timestamp('expires_at'),
    createdAt: timestamp('created_at'),
    revoked: timestamp('revoked'),
    confirmation: jsonb('confirmation'),
    scopes: text('scopes').array().notNull(),
  },
  (table) => [
    index('oauthAccessToken_clientId_idx').on(table.clientId),
    index('oauthAccessToken_sessionId_idx').on(table.sessionId),
    index('oauthAccessToken_userId_idx').on(table.userId),
    index('oauthAccessToken_authorizationCodeId_idx').on(table.authorizationCodeId),
    index('oauthAccessToken_refreshId_idx').on(table.refreshId),
  ],
);

export const oauthConsent = iamSchema.table(
  'oauth_consent',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    clientId: text('client_id')
      .notNull()
      .references(() => oauthClient.clientId, { onDelete: 'cascade' }),
    userId: uuid('user_id').references(() => user.id, { onDelete: 'cascade' }),
    referenceId: text('reference_id'),
    resources: text('resources').array(),
    requestedUserInfoClaims: text('requested_user_info_claims').array(),
    scopes: text('scopes').array().notNull(),
    createdAt: timestamp('created_at'),
    updatedAt: timestamp('updated_at'),
  },
  (table) => [
    index('oauthConsent_clientId_idx').on(table.clientId),
    index('oauthConsent_userId_idx').on(table.userId),
  ],
);

export const oauthClientAssertion = iamSchema.table('oauth_client_assertion', {
  id: uuid('id').defaultRandom().primaryKey(),
  expiresAt: timestamp('expires_at').notNull(),
});

export const iamTables = {
  user,
  session,
  account,
  verification,
  jwks,
  organization,
  member,
  organizationHost,
  login,
  invitation,
  oauthClient,
  oauthResource,
  oauthClientResource,
  oauthRefreshToken,
  oauthAccessToken,
  oauthConsent,
  oauthClientAssertion,
};
