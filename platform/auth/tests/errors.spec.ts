import { AuthError, AuthErrorCode } from '../src/errors';

describe('auth error codes', () => {
  it('keeps AUTH-007 for a session that ended', () => {
    const error = new AuthError(
      AuthErrorCode.sessionEnded,
      'The sign-in session is no longer valid.',
    );
    expect(error.code).toBe('AUTH-007');
    expect(error.status).toBe(401);
  });

  it('uses AUTH-010 when the user is inactive', () => {
    const error = new AuthError(AuthErrorCode.accountInactive, 'This user is inactive.');
    expect(error.code).toBe('AUTH-010');
    expect(error.status).toBe(403);
  });

  it('uses AUTH-011 for a locked session and AUTH-012 for one replaced by a newer sign-in', () => {
    const locked = new AuthError(AuthErrorCode.sessionLocked, 'The session is locked.');
    expect([locked.code, locked.status]).toEqual(['AUTH-011', 403]);
    const elsewhere = new AuthError(AuthErrorCode.signedInElsewhere, 'Signed in elsewhere.');
    expect([elsewhere.code, elsewhere.status]).toEqual(['AUTH-012', 401]);
  });
});
