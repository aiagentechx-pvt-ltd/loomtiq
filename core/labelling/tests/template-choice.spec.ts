import { isKindForSubject, type LabelKind } from '../domain/label-kind-rules';
import { chooseTemplate } from '../domain/template-choice';
import type { LabelTemplateEntry } from '../pack/label-templates-topic';

function layout(
  sizeMm: { widthMm: string; heightMm: string },
  handlingUnitTypeKey: string | null = null,
): LabelTemplateEntry {
  return { kind: 'unit_face', handlingUnitTypeKey, template: { ...sizeMm, elements: [] } };
}

const STOCK = { widthMm: 100, heightMm: 150 };
const ROLL = 'roll';

describe('label layout choice', () => {
  it.each([
    ['width', { widthMm: '101.5', heightMm: '150' }],
    ['height', { widthMm: '100', heightMm: '148.9' }],
  ])(
    'PRT-06 TC8 refuses a layout whose %s differs from the printer label by more than 1 mm',
    (_side, sizeMm) => {
      const choice = chooseTemplate(
        [layout(sizeMm)],
        { kind: 'unit_face', handlingUnitTypeKey: null },
        STOCK,
      );
      expect(choice).toEqual({ problem: 'size_mismatch' });
    },
  );

  it('PRT-06 TC8 accepts a layout exactly 1 mm off the printer label', () => {
    const fitting = layout({ widthMm: '101', heightMm: '149' });
    const choice = chooseTemplate(
      [fitting],
      { kind: 'unit_face', handlingUnitTypeKey: null },
      STOCK,
    );
    expect(choice).toEqual({ template: fitting.template });
  });

  it('PRT-06 prefers the layout of the unit type over the kind layout with no type', () => {
    const general = layout({ widthMm: '100', heightMm: '150' });
    const forRolls = layout({ widthMm: '100.5', heightMm: '150' }, ROLL);
    const wanted: { kind: LabelKind; handlingUnitTypeKey: string } = {
      kind: 'unit_face',
      handlingUnitTypeKey: ROLL,
    };

    expect(chooseTemplate([general, forRolls], wanted, STOCK)).toEqual({
      template: forRolls.template,
    });
    expect(chooseTemplate([general], { ...wanted, handlingUnitTypeKey: 'carton' }, STOCK)).toEqual({
      template: general.template,
    });
  });

  it('PRT-06 answers missing when the kind has no layout', () => {
    const choice = chooseTemplate(
      [layout({ widthMm: '100', heightMm: '150' })],
      { kind: 'bin', handlingUnitTypeKey: null },
      STOCK,
    );
    expect(choice).toEqual({ problem: 'missing' });
  });

  it('PRT-06 prints a bin label only for a place, and a unit label for a unit or a package', () => {
    expect(isKindForSubject('bin', 'place')).toBe(true);
    expect(isKindForSubject('bin', 'handling_unit')).toBe(false);
    expect(isKindForSubject('unit_face', 'declared_package')).toBe(true);
    expect(isKindForSubject('unit_end', 'place')).toBe(false);
  });
});
