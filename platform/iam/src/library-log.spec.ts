import { DrizzleQueryError } from 'drizzle-orm/errors';
import { errorKind } from './error-kind.js';
import { libraryLogger, withoutValues } from './library-log.js';

const failedQuery = new DrizzleQueryError(
  'select "id" from "login" where "login_key" = $1',
  ['emp-4711'],
  Object.assign(new Error('getaddrinfo iam-db'), { code: 'ECONNREFUSED' }),
);

afterEach(() => {
  vi.restoreAllMocks();
});

describe('#1238 what the log says about an error', () => {
  it('#1238 TC2 names the class and the code of its cause', () => {
    expect(errorKind(failedQuery)).toBe('DrizzleQueryError ECONNREFUSED');
    expect(errorKind(new RangeError('emp-4711'))).toBe('RangeError');
  });

  it('#1238 TC1 leaves out a code that could be a typed value', () => {
    expect(errorKind(Object.assign(new Error('x'), { code: 'emp-4711' }))).toBe('Error');
  });

  it('#1238 TC1 names only the type of a thrown value that is no error', () => {
    expect(errorKind('emp-4711')).toBe('string');
  });
});

describe('#1238 what the log keeps of a message of the library', () => {
  it('#1238 TC1 cuts the values of a query', () => {
    expect(withoutValues(failedQuery.message)).toBe(
      'Failed query: select "id" from "login" where "login_key" = $1',
    );
  });

  it('#1238 TC1 keeps only the origin of an address the request named', () => {
    expect(withoutValues('Invalid origin: https://a.example/sign-in?sig=secret')).toBe(
      'Invalid origin: https://a.example',
    );
    expect(withoutValues('Invalid callbackURL: emp-4711\nforged')).toBe(
      'Invalid callbackURL: not an address',
    );
  });

  it('#1238 TC1 keeps a message on one line', () => {
    expect(withoutValues('schema mismatch\n- login\u001b[31m')).toBe(
      'schema mismatch - login [31m',
    );
  });

  it('#1238 TC1 writes only the kind of an error passed with a message, or as the message', () => {
    const written = vi.spyOn(process.stderr, 'write').mockReturnValue(true);

    libraryLogger.log('error', 'INTERNAL_SERVER_ERROR', failedQuery, { email: 'a@b.example' });
    libraryLogger.log('error', failedQuery);

    expect(written.mock.calls.map(([line]) => line)).toEqual([
      '[iam] better-auth error: INTERNAL_SERVER_ERROR DrizzleQueryError ECONNREFUSED\n',
      '[iam] better-auth error: DrizzleQueryError ECONNREFUSED\n',
    ]);
  });
});
