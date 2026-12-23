import { READ_TIMEOUT_MS } from '../api/field-api';
import { withTimeLimit } from '../time-limit';
import { SignInError, SignInErrorCode } from './sign-in-error';

const MILLISECONDS_PER_SECOND = 1000;

export interface PostFloorActivityInput {
  url: string;
  refreshToken: string;
  /** When the person last did something. */
  activeAt: Date;
  now: Date;
  fetchImpl: typeof fetch;
}

/**
 * Tells IAM how long ago the person last did something, which restarts the idle time of their
 * session. It sends an age, because the handheld's clock can be wrong. No error carries the token,
 * and none means that the person is signed out: a refresh that ran meanwhile has used the token up.
 */
export async function postFloorActivity(input: PostFloorActivityInput): Promise<void> {
  const response = await withTimeLimit(
    READ_TIMEOUT_MS,
    (signal) => post(input, signal),
    notReported,
  );
  if (!response.ok) {
    throw new SignInError(
      SignInErrorCode.providerFailed,
      `The activity report was answered with status ${response.status}.`,
    );
  }
}

async function post(input: PostFloorActivityInput, signal: AbortSignal): Promise<Response> {
  const idleMs = input.now.getTime() - input.activeAt.getTime();
  // Rounded up, so the report never claims later activity. A clock that was set back gives 0.
  const idleSeconds = Math.max(0, Math.ceil(idleMs / MILLISECONDS_PER_SECOND));
  try {
    return await input.fetchImpl(input.url, {
      method: 'POST',
      // Never followed: a redirect would send the token on to another address.
      redirect: 'manual',
      // The session cookie of the sign-in would trip the identity provider's origin check.
      credentials: 'omit',
      signal,
      headers: { accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken: input.refreshToken, idleSeconds }),
    });
  } catch {
    throw notReported();
  }
}

function notReported(): SignInError {
  return new SignInError(
    SignInErrorCode.unreachable,
    'The identity provider could not be reached for the activity report.',
  );
}
