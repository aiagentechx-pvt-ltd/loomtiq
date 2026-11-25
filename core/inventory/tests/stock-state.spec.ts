import {
  classifyStockState,
  stockStateRulesSchema,
  unclassifiedStateKey,
  type StockStateRule,
} from '../domain';

const rules: StockStateRule[] = [
  { stateKey: 'held_for_check', statuses: ['quality_hold'], statusReasons: ['awaiting_check'] },
  { stateKey: 'on_hold', statuses: ['quality_hold'] },
  { stateKey: 'available', statuses: ['available'] },
];

const heldLine = { locationType: 'storage', status: 'quality_hold', statusReason: null } as const;

function issuesOf(input: unknown): { path: PropertyKey[]; message: string }[] {
  const result = stockStateRulesSchema.safeParse(input);
  return result.success ? [] : result.error.issues;
}

describe('stock state classifier', () => {
  it('INV-T07 TC1 picks the first rule that fits, falling back to the broader rule', () => {
    expect(classifyStockState(rules, { ...heldLine, statusReason: 'awaiting_check' })).toBe(
      'held_for_check',
    );
    expect(classifyStockState(rules, { ...heldLine, statusReason: 'other_reason' })).toBe(
      'on_hold',
    );
    expect(classifyStockState(rules, heldLine)).toBe('on_hold');
  });

  it('INV-T07 TC2 lets an earlier location rule win over a later status rule', () => {
    const withLocationFirst = [
      { stateKey: 'arriving', locationTypes: ['receiving' as const] },
      ...rules,
    ];
    const line = { locationType: 'receiving', status: 'available', statusReason: null } as const;

    expect(classifyStockState(withLocationFirst, line)).toBe('arriving');
    expect(classifyStockState(rules, line)).toBe('available');
  });

  it('INV-T07 TC3 reports a line no rule fits as unclassified', () => {
    const damagedLine = { locationType: 'storage', status: 'damaged', statusReason: null } as const;

    expect(classifyStockState(rules, damagedLine)).toBe(unclassifiedStateKey);
  });

  it('INV-T07 TC4 does not let a missing reason fit a rule that lists reasons', () => {
    const reasonOnly = [{ stateKey: 'held_for_check', statusReasons: ['awaiting_check'] }];

    expect(classifyStockState(reasonOnly, heldLine)).toBe(unclassifiedStateKey);
  });

  it.each([
    ['an empty rule list', [], []],
    ['an empty statuses list', [{ stateKey: 'on_hold', statuses: [] }], ['0', 'statuses']],
    ['an unknown status', [{ stateKey: 'on_hold', statuses: ['paused'] }], ['0', 'statuses', '0']],
    [
      'an unknown location type',
      [{ stateKey: 'on_hold', locationTypes: ['attic'] }],
      ['0', 'locationTypes', '0'],
    ],
    ['a bad state key', [{ stateKey: 'On Hold' }], ['0', 'stateKey']],
  ])('INV-T07 TC5 rejects %s and names the field', (_name, input, path) => {
    const issues = issuesOf(input);

    expect(issues).toHaveLength(1);
    expect(issues[0]?.path.map(String)).toEqual(path);
    expect(issues[0]?.message).not.toBe('');
  });

  it('INV-T07 TC6 rejects a rule placed after a match-everything rule, naming its position', () => {
    const issues = issuesOf([
      { stateKey: 'on_hold', statuses: ['quality_hold'] },
      { stateKey: 'anything' },
      { stateKey: 'available', statuses: ['available'] },
    ]);

    expect(issues).toHaveLength(1);
    expect(issues[0]?.path).toEqual([2]);
    expect(issues[0]?.message).toContain('Rule 3');
  });

  it('INV-T07 TC6 accepts a match-everything rule placed last', () => {
    const lastIsCatchAll = [
      { stateKey: 'on_hold', statuses: ['quality_hold'] },
      { stateKey: 'anything' },
    ];

    expect(stockStateRulesSchema.safeParse(lastIsCatchAll).success).toBe(true);
  });
});
