import { SignInError, SignInErrorCode } from './sign-in-error';

const STATUS_TOO_MANY_REQUESTS = 429;

/** The error for a 429 answer, with the wait it names; undefined for any other answer. */
export function throttledErrorOf(response: Response): SignInError | undefined {
  if (response.status !== STATUS_TOO_MANY_REQUESTS) {
    return undefined;
  }
  return new SignInError(
    SignInErrorCode.throttled,
    'Too many sign-in attempts. Try again later.',
    retryAfterSecondsOf(response.headers),
  );
}

/** The sign-in service's own limiter answers `Retry-After`; the library under it, `X-Retry-After`. */
function retryAfterSecondsOf(headers: Headers): number | undefined {
  const seconds = Number(headers.get('retry-after') ?? headers.get('x-retry-after'));
  return Number.isInteger(seconds) && seconds > 0 ? seconds : undefined;
}
