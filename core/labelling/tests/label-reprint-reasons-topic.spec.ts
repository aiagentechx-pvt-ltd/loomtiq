import { labellingPackTopics } from '../index';
import { labelReprintReasonsPackSchema } from '../pack/label-reprint-reasons-topic';

const missingLabel = { code: 'label_missing', messageKey: 'labelling.reprint.label_missing' };

describe('label reprint reasons pack topic', () => {
  it('PRT-07 is listed under its topic file name', () => {
    expect(labellingPackTopics['label-reprint-reasons']).toBe(labelReprintReasonsPackSchema);
  });

  it('PRT-07 accepts a list of reasons with a code and a message key', () => {
    expect(labelReprintReasonsPackSchema.safeParse({ reasons: [missingLabel] }).success).toBe(true);
  });

  it('PRT-07 refuses a reason listed twice, naming it', () => {
    const parsed = labelReprintReasonsPackSchema.safeParse({
      reasons: [missingLabel, missingLabel],
    });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.message).toContain('label_missing');
  });

  it('PRT-07 refuses a code a reprint request could never carry', () => {
    const upperCase = { ...missingLabel, code: 'Label Missing' };
    expect(labelReprintReasonsPackSchema.safeParse({ reasons: [upperCase] }).success).toBe(false);
  });

  it('PRT-07 refuses a message key that is not dotted words', () => {
    const plain = { ...missingLabel, messageKey: 'missing' };
    expect(labelReprintReasonsPackSchema.safeParse({ reasons: [plain] }).success).toBe(false);
  });

  it('PRT-07 refuses an empty list', () => {
    expect(labelReprintReasonsPackSchema.safeParse({ reasons: [] }).success).toBe(false);
  });
});
