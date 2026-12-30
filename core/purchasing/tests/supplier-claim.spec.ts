import { claimAfter } from '../domain/supplier-claim';

describe('what is left of a claim', () => {
  it.each([
    { kind: 'settled_with_goods', quantity: '4', left: { open: '6', status: 'partly_settled' } },
    { kind: 'settled_with_goods', quantity: '10', left: { open: '0', status: 'settled' } },
    { kind: 'settled_without_goods', quantity: '10', left: { open: '0', status: 'settled' } },
    { kind: 'withdrawn', quantity: '10', left: { open: '0', status: 'withdrawn' } },
  ] as const)('#2415 TC1 of 10 open and $quantity $kind is $left.status', (taken) => {
    expect(claimAfter('10', taken)).toEqual(taken.left);
  });
});
