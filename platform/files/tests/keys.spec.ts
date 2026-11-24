import { buildObjectKey, buildPrefix, InvalidObjectKeyError, parseObjectKey } from '../src';

describe('object keys', () => {
  it('prefixes every key with the tenant and keeps only a safe extension', () => {
    const key = buildObjectKey({ tenantId: 'demo-textiles', folders: ['contracts', '2026'], fileId: 'f1', fileName: 'My Contract.PDF' });
    expect(key).toBe('demo-textiles/contracts/2026/f1.pdf');
  });

  it('drops an unsafe extension instead of copying it', () => {
    expect(buildObjectKey({ tenantId: 't1', fileId: 'f1', fileName: 'a.p/../df' })).toBe('t1/f1');
  });

  it.each(['..', '.', '', 'a/b', 'a\\b', '%2e%2e', 'a b', '.hidden', 'a..b'])('rejects folder %j', (folder) => {
    expect(() => buildObjectKey({ tenantId: 't1', folders: [folder], fileId: 'f1' })).toThrow(InvalidObjectKeyError);
  });

  it.each(['', 'a/b', '../t2', 'a b', '-x'])('rejects tenant id %j', (tenantId) => {
    expect(() => buildObjectKey({ tenantId, fileId: 'f1' })).toThrow(InvalidObjectKeyError);
    expect(() => buildPrefix(tenantId)).toThrow(InvalidObjectKeyError);
  });

  it('parses a key only for its own tenant', () => {
    const key = buildObjectKey({ tenantId: 't1', fileId: 'f1' });
    expect(parseObjectKey(key, 't1')).toBe(key);
    expect(() => parseObjectKey(key, 't2')).toThrow(/does not belong/);
  });

  it.each(['t1/../t2/f1', 't1//f1', 't1/./f1', 't1/a\\b', 't1/%2e%2e/f1', 't1', 't1/f1\n'])('rejects raw key %j', (raw) => {
    expect(() => parseObjectKey(raw, 't1')).toThrow(InvalidObjectKeyError);
  });

  it('does not let a tenant id act as a prefix of another tenant', () => {
    expect(() => parseObjectKey('t10/f1', 't1')).toThrow(/does not belong/);
    expect(buildPrefix('t1', ['a'])).toBe('t1/a/');
  });
});
