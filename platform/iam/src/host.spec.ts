import { normaliseHost } from './host.js';

describe('normaliseHost', () => {
  it('lower-cases and drops the port and the trailing dot', () => {
    expect(normaliseHost('Acme.Example.COM:3100')).toBe('acme.example.com');
    expect(normaliseHost('localhost')).toBe('localhost');
    expect(normaliseHost('acme.example.com.')).toBe('acme.example.com');
    expect(normaliseHost('127.0.0.1:8080')).toBe('127.0.0.1');
    expect(normaliseHost('[::1]:3100')).toBe('[::1]');
  });

  it('refuses a missing or malformed host', () => {
    for (const value of [
      undefined,
      null,
      '',
      ' ',
      'a b',
      'acme..com',
      '-acme.com',
      'a/b',
      'a@b.com',
    ]) {
      expect(normaliseHost(value)).toBeNull();
    }
  });
});
