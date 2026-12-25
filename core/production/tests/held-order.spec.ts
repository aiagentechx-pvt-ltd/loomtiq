import { assertRequestIsHeld } from '../application/held-order';

const requestOf = (materialRequestId: string | null) => ({ materialRequestId });

describe('the request of an order that is being changed', () => {
  it('#1501 TC2 asks to try again when the order got its request between the two locks', () => {
    const attempt = () => assertRequestIsHeld(requestOf('request_a'), null);
    expect(attempt).toThrow(expect.objectContaining({ code: 'write_conflict_retry' }));
  });

  it('#1501 TC2 goes on with the request that is held, and with an order that has none', () => {
    const held = { materialRequestId: 'request_a' };
    expect(() => assertRequestIsHeld(held, held)).not.toThrow();
    expect(() => assertRequestIsHeld(requestOf(null), null)).not.toThrow();
  });
});
