import { locationPath } from '../domain/location-path';

describe('locationPath', () => {
  it('INV-T11b TC1 builds a root and a nested path and refuses a bad code', () => {
    expect(locationPath(null, 'main')).toBe('main');
    expect(locationPath('main/rack_a', 'bin_01')).toBe('main/rack_a/bin_01');
    expect(() => locationPath(null, 'a/b')).toThrow(/"a\/b"/);
    expect(() => locationPath(null, '')).toThrow(/""/);
    expect(() => locationPath(null, 'bad code')).toThrow(/"bad code"/);
  });
});
