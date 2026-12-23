import { z } from 'zod';

// 10.0.2.2 is how the Android emulator reaches the host machine.
const PLAIN_HTTP_HOSTS: readonly string[] = ['localhost', '127.0.0.1', '10.0.2.2'];

const ISSUER_MESSAGE =
  'must be an absolute https URL (http is accepted only for localhost, 127.0.0.1 and 10.0.2.2)';

export const issuerUrl = z.string().refine((value) => {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:') {
      return true;
    }
    return url.protocol === 'http:' && PLAIN_HTTP_HOSTS.includes(url.hostname);
  } catch {
    return false;
  }
}, ISSUER_MESSAGE);
