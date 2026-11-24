import { withApiVersion } from './api-version';

function urlSentFor(input: RequestInfo | URL): RequestInfo | URL {
  const sent: Array<RequestInfo | URL> = [];
  const base: typeof fetch = (url) => {
    sent.push(url);
    return Promise.resolve(new Response());
  };
  void withApiVersion(base)(input);
  return sent[0] ?? '';
}

describe('withApiVersion', () => {
  it('sends a module route under /v1, keeping its query', () => {
    expect(urlSentFor('/master-data/organisation/branches?page=2')).toBe(
      '/v1/master-data/organisation/branches?page=2',
    );
  });

  it('leaves the sign-in routes where they are', () => {
    expect(urlSentFor('/auth/menu')).toBe('/auth/menu');
    expect(urlSentFor('/auth')).toBe('/auth');
  });

  it('does not version a path twice', () => {
    expect(urlSentFor('/v1/access/users')).toBe('/v1/access/users');
  });

  it('leaves an absolute address to another origin alone', () => {
    expect(urlSentFor('https://storage.example.test/upload')).toBe(
      'https://storage.example.test/upload',
    );
    expect(urlSentFor('//storage.example.test/upload')).toBe('//storage.example.test/upload');
  });

  it('versions a route whose name only starts like the sign-in root', () => {
    expect(urlSentFor('/authors')).toBe('/v1/authors');
  });
});
