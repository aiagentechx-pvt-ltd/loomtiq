import { describe, expect, it } from 'vitest';
import { assertPrinterAddress, InvalidNetworkError, parseNetworks } from '../src';

/** Allows every address, so a refusal can only come from the rule under test. */
const EVERYWHERE = parseNetworks('0.0.0.0/0');

const notAllowed = expect.objectContaining({ code: 'printer_address_not_allowed' });

describe('#913 printer address guard', () => {
  it.each(['10.1.2.3', '172.16.0.9', '192.168.1.50', '203.0.113.7'])(
    '#913 TC2 accepts the dotted-quad address %s when the list covers it',
    (host) => {
      expect(() => assertPrinterAddress({ host }, EVERYWHERE)).not.toThrow();
    },
  );

  it.each([
    'printer.example.com',
    'localhost',
    '::1',
    '::ffff:192.168.1.5',
    '[fe80::1]',
    '2130706433',
    '0x7f.1',
    '0xc0.0xa8.0x01.0x05',
    '192.168.1',
    '192.168.1.5.6',
    '192.168.001.5',
    '0300.0250.01.05',
    '00.1.2.3',
    '192.168.1.256',
    '192.168.1.-5',
    '192.168.1.5.',
    '192.168.1.5:9100',
    '192.168.1.5/32',
    '192.168..5',
    ' 192.168.1.5',
    '192.168.1.5\n',
    '192.168.1.5\0.example.com',
    '1e1.2.3.4',
    '١٩٢.168.1.5',
    '',
  ])('#913 TC2 refuses %j, which is not a dotted-quad IPv4 address', (host) => {
    expect(() => assertPrinterAddress({ host }, EVERYWHERE)).toThrow(notAllowed);
  });

  it('#913 TC2 names a refused host on one line and cuts a long one', () => {
    const refusalOf = (host: string) => {
      try {
        assertPrinterAddress({ host }, EVERYWHERE);
        return 'accepted';
      } catch (error) {
        return String(error);
      }
    };
    expect(refusalOf('192.168.1.5\nlevel=info')).toContain('"192.168.1.5\\nlevel=info"');
    expect(refusalOf('x'.repeat(65))).toContain(`"${'x'.repeat(64)}"`);
  });

  it.each([
    '0.0.0.0',
    '0.255.255.255',
    '127.0.0.0',
    '127.0.0.1',
    '127.255.255.255',
    '169.254.0.0',
    '169.254.169.254',
    '169.254.255.255',
    '224.0.0.0',
    '239.255.255.255',
    '240.0.0.1',
    '255.255.255.255',
  ])('#913 TC3 refuses %s even when the allow-list covers or names it', (host) => {
    expect(() => assertPrinterAddress({ host }, EVERYWHERE)).toThrow(notAllowed);
    expect(() => assertPrinterAddress({ host }, parseNetworks(`${host}/32`))).toThrow(notAllowed);
  });

  it.each([
    '1.0.0.0',
    '126.255.255.255',
    '128.0.0.0',
    '169.253.255.255',
    '169.255.0.0',
    '223.255.255.255',
  ])('#913 TC3 accepts %s, just outside an always-refused range', (host) => {
    expect(() => assertPrinterAddress({ host }, EVERYWHERE)).not.toThrow();
  });

  it('#913 TC4 accepts only addresses inside a listed network', () => {
    const allowed = parseNetworks('192.168.10.0/24, 10.0.0.7/32');
    for (const host of ['192.168.10.0', '192.168.10.255', '10.0.0.7']) {
      expect(() => assertPrinterAddress({ host }, allowed)).not.toThrow();
    }
    for (const host of ['192.168.9.255', '192.168.11.0', '10.0.0.6', '10.0.0.8']) {
      expect(() => assertPrinterAddress({ host }, allowed)).toThrow(notAllowed);
    }
  });

  it.each(['', '  '])('#913 TC4 refuses every address when the setting is %j', (setting) => {
    expect(() => assertPrinterAddress({ host: '192.168.10.5' }, parseNetworks(setting))).toThrow(
      expect.objectContaining({ code: 'printing_not_configured' }),
    );
  });

  it.each([0, 22, 80, 9101, Number.NaN])('#913 TC5 refuses port %s', (port) => {
    expect(() => assertPrinterAddress({ host: '192.168.10.5', port }, EVERYWHERE)).toThrow(
      notAllowed,
    );
  });

  it('#913 TC5 accepts port 9100 when a caller passes it', () => {
    expect(() =>
      assertPrinterAddress({ host: '192.168.10.5', port: 9100 }, EVERYWHERE),
    ).not.toThrow();
  });
});

describe('#913 parseNetworks', () => {
  it.each([
    'printers',
    '192.168.10.0',
    '192.168.10.0/',
    '192.168.10.0/33',
    '192.168.10.0/-1',
    '192.168.10.0/024',
    '192.168.10.0/24/8',
    '192.168.10.0/255.255.255.0',
    '192.168.10/24',
    '192.168.010.0/24',
    'fd00::/8',
    '192.168.10.5/24',
  ])('#913 TC10 refuses the entry %s and names it', (entry) => {
    const parse = () => parseNetworks(`10.0.0.0/8, ${entry}`);
    expect(parse).toThrow(InvalidNetworkError);
    expect(parse).toThrow(`"${entry}"`);
  });

  it.each(['10.0.0.0/8,', ',10.0.0.0/8', '10.0.0.0/8,,192.168.0.0/16'])(
    '#913 TC10 refuses the blank entry in %j',
    (setting) => {
      expect(() => parseNetworks(setting)).toThrow('""');
    },
  );
});
