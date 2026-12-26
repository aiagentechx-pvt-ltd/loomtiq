import { holdReasonsPackSchema, inventoryPackTopics } from '../domain';

const damaged = { code: 'damage_suspected', messageKey: 'pack.sample.holdReason.damageSuspected' };

const problemsOf = (pack: unknown) =>
  holdReasonsPackSchema.safeParse(pack).error?.issues.map(({ path, message }) => ({
    path: path.join('.'),
    message,
  }));

describe('hold reasons pack topic', () => {
  it('#1760 TC1 is a topic a pack may bring', () => {
    expect(inventoryPackTopics['hold-reasons'].parse({ reasons: [damaged] })).toEqual({
      reasons: [damaged],
    });
  });

  it('#1760 TC3 refuses a repeated code, naming it', () => {
    expect(problemsOf({ reasons: [damaged, damaged] })).toEqual([
      { path: 'reasons.1.code', message: 'Reason "damage_suspected" is listed more than once.' },
    ]);
  });

  it.each(['awaiting_qc', 'hold_released'])('#1760 TC3 refuses the reserved code %s', (code) => {
    expect(problemsOf({ reasons: [{ ...damaged, code }] })).toEqual([
      { path: 'reasons.0.code', message: expect.stringContaining(code) },
    ]);
  });

  it('#1760 TC3 refuses a topic that lists no reason', () => {
    expect(problemsOf({ reasons: [] })).toEqual([
      { path: 'reasons', message: 'Reasons must list at least one reason.' },
    ]);
  });
});
