import type { MenuResponse } from '../session/menu';
import { utcWorkingContext } from './working-context';

/** The server's answers at the start of the app for a signed-in user with this menu, by path. */
export function signedInAnswers(menu: MenuResponse): Record<string, unknown> {
  return {
    '/auth/menu': menu,
    '/auth/session': {
      ['data']: {
        state: 'active',
        idleLimitSeconds: 300,
        warnAtSeconds: 240,
        absoluteExpiresAt: '2099-01-01T00:00:00.000Z',
        keepSignedIn: false,
      },
    },
    '/auth/context': { ['data']: utcWorkingContext },
  };
}

/** Answers `fetch` by path. Any other path is refused as if nobody were signed in. */
export function stubAnswers(answers: Readonly<Record<string, unknown>>): void {
  vi.stubGlobal('fetch', async (url: RequestInfo | URL) => {
    const [path = ''] = String(url).split('?');
    return path in answers
      ? Response.json(answers[path])
      : Response.json({ code: 'AUTH-001' }, { status: 401 });
  });
}
