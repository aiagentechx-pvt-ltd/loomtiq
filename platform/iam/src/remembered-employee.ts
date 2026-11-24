import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * The remembered employee: the code and display name of the last person who signed in on this
 * browser, so the sign-in page can show "Welcome back" and ask for the password only.
 *
 * The cookie is on the IAM host with no `Domain`, so each customer host keeps its own. It is
 * `HttpOnly`: the page never reads it in the browser, the server reads it when it renders the
 * page and puts the two values into the HTML. It holds only the code and the name, nothing that
 * signs anyone in. It is signed with IAM's secret, so a value this server did not write is ignored. There is no route that turns a code into a name, because that would reveal which
 * codes exist.
 */
export const REMEMBERED_COOKIE = 'lq_employee';

/** One hundred and eighty days. */
export const REMEMBERED_MAX_AGE_SECONDS = 180 * 24 * 60 * 60;

const CODE_LIMIT = 64;
const NAME_LIMIT = 120;

export type RememberedEmployee = { code: string; name: string };

/** The signature of a payload, keyed from IAM's secret for this cookie only. */
function sign(secret: string, payload: string): Buffer {
  const key = createHmac('sha256', secret).update('lq-remembered-employee').digest();
  return createHmac('sha256', key).update(payload).digest();
}

/** `payload.signature`, both base64url. */
export function encodeRemembered(person: RememberedEmployee, secret: string): string {
  const payload = Buffer.from(JSON.stringify({ c: person.code, n: person.name }), 'utf8').toString(
    'base64url',
  );
  return `${payload}.${sign(secret, payload).toString('base64url')}`;
}

/** The person a cookie value names, or null when it is not one this code wrote. */
export function decodeRemembered(
  value: string | null | undefined,
  secret: string,
): RememberedEmployee | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 1024) {
    return null;
  }
  const [payload, signature, ...rest] = value.split('.');
  if (!payload || !signature || rest.length > 0) {
    return null;
  }
  const given = Buffer.from(signature, 'base64url');
  const expected = sign(secret, payload);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return null;
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (typeof parsed !== 'object' || parsed === null) {
      return null;
    }
    const { c, n } = parsed as { c?: unknown; n?: unknown };
    if (
      typeof c !== 'string' ||
      typeof n !== 'string' ||
      c.length === 0 ||
      n.length === 0 ||
      c.length > CODE_LIMIT ||
      n.length > NAME_LIMIT
    ) {
      return null;
    }
    return { code: c, name: n };
  } catch {
    return null;
  }
}

/** The value of one cookie in a `Cookie` header. */
export function readCookieValue(header: string | null | undefined, name: string): string | null {
  for (const part of (header ?? '').split(';')) {
    const index = part.indexOf('=');
    if (index !== -1 && part.slice(0, index).trim() === name) {
      return part.slice(index + 1).trim();
    }
  }
  return null;
}

/**
 * The attributes of the cookie. `SameSite=Lax`, not `Strict`: the page is reached by a redirect
 * from another site (the product), and a strict cookie would be left out of that first request.
 */
export function rememberedCookieAttributes(secure: boolean): {
  httpOnly: true;
  sameSite: 'lax';
  path: '/';
  secure: boolean;
} {
  return { httpOnly: true, sameSite: 'lax', path: '/', secure };
}

/** A `Set-Cookie` value that removes the cookie. */
export function clearedRememberedCookie(secure: boolean): string {
  return `${REMEMBERED_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
}

/** Where a person's name for the cookie comes from: the display name, as the product shows it. */
export function rememberedFrom(code: string, name: string): RememberedEmployee | null {
  const trimmed = name.trim();
  return code.length > 0 && code.length <= CODE_LIMIT && trimmed.length > 0
    ? { code, name: trimmed.slice(0, NAME_LIMIT) }
    : null;
}
