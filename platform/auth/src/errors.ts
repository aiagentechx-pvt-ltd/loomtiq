export const AuthErrorCode = {
  unauthenticated: 'AUTH-001',
  invalidToken: 'AUTH-002',
  missingClaims: 'AUTH-003',
  foreignTenant: 'AUTH-004',
  missingPermission: 'AUTH-005',
  outsideScope: 'AUTH-006',
  sessionEnded: 'AUTH-007',
  invalidCallback: 'AUTH-008',
  providerFailed: 'AUTH-009',
  accountInactive: 'AUTH-010',
  sessionLocked: 'AUTH-011',
  signedInElsewhere: 'AUTH-012',
} as const;

export type AuthErrorCode = (typeof AuthErrorCode)[keyof typeof AuthErrorCode];

const STATUS: Record<AuthErrorCode, number> = {
  'AUTH-001': 401,
  'AUTH-002': 401,
  'AUTH-003': 401,
  'AUTH-004': 403,
  'AUTH-005': 403,
  'AUTH-006': 403,
  'AUTH-007': 401,
  'AUTH-008': 400,
  'AUTH-009': 502,
  'AUTH-010': 403,
  'AUTH-011': 403,
  'AUTH-012': 401,
};

export class AuthError extends Error {
  readonly status: number;

  constructor(
    readonly code: AuthErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'AuthError';
    this.status = STATUS[code];
  }
}
