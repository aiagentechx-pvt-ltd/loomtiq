import { clientAddress, throttleAddress } from './client-address.js';

describe('clientAddress', () => {
  it('uses the socket peer and ignores X-Forwarded-For when no proxy is trusted', () => {
    expect(clientAddress({ forwardedFor: '6.6.6.6, 7.7.7.7', peer: '203.0.113.5', hops: 0 })).toBe(
      '203.0.113.5',
    );
  });

  it('takes the entry the trusted proxy added, counted from the right', () => {
    const header = '6.6.6.6, 198.51.100.9';
    expect(clientAddress({ forwardedFor: header, peer: '10.0.0.2', hops: 1 })).toBe('198.51.100.9');
    expect(clientAddress({ forwardedFor: header, peer: '10.0.0.2', hops: 2 })).toBe('6.6.6.6');
  });

  it('cannot be moved by entries a client puts on the left', () => {
    expect(
      clientAddress({ forwardedFor: '1.1.1.1, 2.2.2.2, 198.51.100.9', peer: '10.0.0.2', hops: 1 }),
    ).toBe('198.51.100.9');
  });

  it('falls back to the peer when the header is short, missing or not an address', () => {
    expect(clientAddress({ forwardedFor: '198.51.100.9', peer: '10.0.0.2', hops: 2 })).toBe(
      '10.0.0.2',
    );
    expect(clientAddress({ forwardedFor: null, peer: '10.0.0.2', hops: 1 })).toBe('10.0.0.2');
    expect(clientAddress({ forwardedFor: 'not-an-ip', peer: '10.0.0.2', hops: 1 })).toBe(
      '10.0.0.2',
    );
  });

  it('keys an IPv6 address by its /64, however it is written', () => {
    const peer = (address: string) => clientAddress({ forwardedFor: null, peer: address, hops: 0 });
    expect(peer('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2::/64');
    expect(peer('2001:DB8:1:2::1')).toBe('2001:db8:1:2::/64');
    expect(peer('2001:db8:1:2:ffff:ffff:ffff:ffff')).toBe(peer('2001:0db8:0001:0002::5'));
    expect(peer('2001:db8:1:3::1')).not.toBe(peer('2001:db8:1:2::1'));
    expect(peer('::1')).toBe('0:0:0:0::/64');
    expect(
      clientAddress({ forwardedFor: '6.6.6.6, 2001:db8:9:9:1:2:3:4', peer: '10.0.0.2', hops: 1 }),
    ).toBe('2001:db8:9:9::/64');
  });

  it('strips the IPv4-mapped prefix and answers null when nothing is known', () => {
    expect(clientAddress({ forwardedFor: null, peer: '::ffff:192.0.2.1', hops: 0 })).toBe(
      '192.0.2.1',
    );
    expect(clientAddress({ forwardedFor: null, peer: undefined, hops: 0 })).toBeNull();
  });
});

describe('throttleAddress', () => {
  it('keys an IPv6 address by its /64 and leaves IPv4 and a bucket name alone', () => {
    expect(throttleAddress('2001:db8:1:2:aaaa:bbbb:cccc:dddd')).toBe('2001:db8:1:2::/64');
    expect(throttleAddress('::ffff:203.0.113.5')).toBe('203.0.113.5');
    expect(throttleAddress('203.0.113.5')).toBe('203.0.113.5');
    expect(throttleAddress('unknown:tenant-1')).toBe('unknown:tenant-1');
  });
});
