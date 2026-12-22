import { labellingPackTopics, labelTemplatesPackSchema } from '../pack/label-templates-topic';

const unitLayout = {
  kind: 'unit_face',
  handlingUnitTypeKey: null,
  template: { widthMm: '100', heightMm: '150', elements: [] },
};

describe('label templates pack topic', () => {
  it('PRT-06 is listed under its topic file name', () => {
    expect(labellingPackTopics['label-templates']).toBe(labelTemplatesPackSchema);
  });

  it('PRT-06 refuses two layouts for the same kind and unit type', () => {
    const parsed = labelTemplatesPackSchema.safeParse({ templates: [unitLayout, unitLayout] });
    expect(parsed.success).toBe(false);
    expect(parsed.error?.issues[0]?.message).toContain('unit_face');
  });

  it('PRT-06 refuses a layout size that is not a millimetre decimal string', () => {
    const wrongSize = { ...unitLayout, template: { ...unitLayout.template, widthMm: 100 } };
    expect(labelTemplatesPackSchema.safeParse({ templates: [wrongSize] }).success).toBe(false);
  });
});
