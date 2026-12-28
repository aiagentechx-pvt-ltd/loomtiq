import { purchasingPackTopics, restClosurePackSchema } from '../domain';

const reasons = [
  {
    code: 'supplier_will_not_deliver',
    messageKey: 'pack.apparel.restReason.supplier_will_not_deliver',
  },
  { code: 'buyer_cancelled', messageKey: 'pack.apparel.restReason.buyer_cancelled' },
  { code: 'delivered_elsewhere', messageKey: 'pack.apparel.restReason.delivered_elsewhere' },
];

function problemsOf(pack: unknown): string[] {
  const parsed = restClosurePackSchema.safeParse(pack);
  return parsed.success
    ? []
    : parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
}

describe('rest closure pack topic', () => {
  it('#2098 TC1 accepts three reasons, each a lower-case code and a message key', () => {
    expect(problemsOf({ reasons })).toEqual([]);
  });

  it('#2098 TC2 refuses a pack with no reasons, naming the reasons', () => {
    expect(problemsOf({ reasons: [] })).toEqual([
      'reasons: Reasons must list at least one reason.',
    ]);
  });

  it('#2098 TC2 refuses a repeated reason, naming its code', () => {
    expect(problemsOf({ reasons: [reasons[0], reasons[0]] })).toEqual([
      'reasons.1.code: Reason "supplier_will_not_deliver" is listed more than once.',
    ]);
  });

  it('#2098 TC2 refuses a code with a capital letter, naming the reason', () => {
    expect(
      problemsOf({
        reasons: [
          { code: 'Buyer_cancelled', messageKey: 'pack.apparel.restReason.buyer_cancelled' },
        ],
      }),
    ).toEqual([expect.stringMatching(/^reasons\.0\.code: /)]);
  });

  it('#2098 TC3 lists rest-closure beside package-weight', () => {
    expect(restClosurePackSchema).toBeDefined();
    expect(purchasingPackTopics['rest-closure']).toBe(restClosurePackSchema);
    expect(purchasingPackTopics['package-weight']).toBeDefined();
  });
});
