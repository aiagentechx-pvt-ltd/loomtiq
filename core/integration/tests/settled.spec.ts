import { throwRejected } from '../application/settled';

const failed = (message: string) => ({ status: 'rejected', reason: new Error(message) }) as const;

describe('the errors of calls that all had to end first', () => {
  it('#497 TC1 throws nothing when every call succeeded', () => {
    expect(() => throwRejected([{ status: 'fulfilled', value: 1 }], 'Both failed.')).not.toThrow();
  });

  it('#497 TC1 throws the one error as it is', () => {
    expect(() => throwRejected([failed('No outbox.')], 'Both failed.')).toThrow('No outbox.');
  });

  it('#497 TC1 throws several errors together, so that none hides another', () => {
    const throwBoth = () =>
      throwRejected([failed('No outbox.'), failed('No disk.')], 'Both failed.');

    expect(throwBoth).toThrow(AggregateError);
    expect(throwBoth).toThrow('Both failed.');
  });
});
