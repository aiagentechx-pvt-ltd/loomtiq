import { decodeDeliveryCursor, encodeDeliveryCursor } from '../domain/page-cursor';

const place = {
  queuedAt: '2026-12-21T10:00:00.123Z',
  deliveryId: '019b3f2a-0000-7000-8000-000000000001',
};
const tokenOf = (value: string) => Buffer.from(value).toString('base64url');

describe('the page token of the deliveries', () => {
  it('#498 TC4 gives back the place it was made of', () => {
    expect(decodeDeliveryCursor(encodeDeliveryCursor(place))).toEqual(place);
  });

  it.each([
    ['is no JSON', 'next'],
    ['has no place', tokenOf('{}')],
    ['names no delivery', encodeDeliveryCursor({ ...place, deliveryId: 'a' })],
    [
      'has a year the database does not know',
      encodeDeliveryCursor({ ...place, queuedAt: '0000-12-21T10:00:00.123Z' }),
    ],
  ])('#498 TC4 is not valid when it %s', (_reason, token) => {
    expect(decodeDeliveryCursor(token)).toBeNull();
  });
});
