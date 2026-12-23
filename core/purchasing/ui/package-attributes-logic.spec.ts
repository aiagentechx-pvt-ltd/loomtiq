import { describe, expect, it } from 'vitest';
import { translate } from '@loomtiq/ui/shell';
import { blankPackage, packageProblemsOf } from './declared-packages-logic';
import {
  attributeFieldKey,
  attributeProblem,
  suppliedAttributesOf,
  withType,
  type PackageType,
} from './package-attributes-logic';
import { openOrderLineSample, packageTypeSample } from './purchasing-sample';

function typeOf(typeKey: string): PackageType {
  const type = packageTypeSample.find((candidate) => candidate.typeKey === typeKey);
  if (!type) throw new Error(`The sample has no package type ${typeKey}.`);
  return type;
}

const drum = typeOf('drum');
const carton = typeOf('carton');
const drumWith = (attributes: Record<string, string>) => ({
  ...blankPackage(),
  typeKey: 'drum',
  attributes,
});

function problemOf(code: string, typed: string): string | null {
  const attribute = drum.attributes.find((candidate) => candidate.code === code);
  if (!attribute) throw new Error(`A drum has no attribute ${code}.`);
  return attributeProblem(attribute, drumWith({ [code]: typed }), translate);
}

describe('the attributes sent for a package', () => {
  it('#40 TC1 are strings from the supplier, with a unit on decimals only and blanks left out', () => {
    const draft = drumWith({ fill_height: ' 41.50 ', best_before: '2027-03-31', remark: '  ' });

    expect(suppliedAttributesOf(draft, drum)).toEqual([
      { code: 'fill_height', value: '41.5', unit: 'CMT', source: 'supplier' },
      { code: 'best_before', value: '2027-03-31', source: 'supplier' },
    ]);
  });
});

describe('the rules of an attribute', () => {
  it.each(['', '   '])('#40 TC2 a required one is asked for when it is "%s"', (typed) => {
    expect(problemOf('fill_height', typed)).toBe('This package type needs a value here.');
    expect(problemOf('remark', typed)).toBeNull();
  });

  it.each(['abc', '05', '1,5', '1e3'])('#40 TC2 "%s" is not a number', (typed) => {
    expect(problemOf('fill_height', typed)).toBe('Enter a number, without separators.');
  });

  it('#40 TC2 a decimal with too many decimals for its unit is refused, never rounded', () => {
    expect(problemOf('fill_height', '41.55')).toBe('cm allows at most 1 decimals.');
  });

  it.each(['0', '-4.5', '-12345678901234', '12345678901234', '41.50'])(
    '#40 TC2 %s fits, because an attribute may be zero or below',
    (typed) => {
      expect(problemOf('fill_height', typed)).toBeNull();
    },
  );

  it('#40 TC2 15 digits before the point are refused', () => {
    expect(problemOf('fill_height', '123456789012345')).toBe(
      'Enter at most 14 digits before the decimal point.',
    );
  });

  it('#40 TC2 an attribute whose code every object has is empty until it is given', () => {
    const [required] = drum.attributes;
    if (!required) throw new Error('A drum has no attribute.');

    expect(attributeProblem({ ...required, code: 'constructor' }, drumWith({}), translate)).toBe(
      'This package type needs a value here.',
    );
  });

  it('#40 TC2 an attribute with the code of a package field keeps its problem to itself', () => {
    const [{ line } = {}] = openOrderLineSample;
    if (!line) throw new Error('The sample has no open order line.');
    const [required] = drum.attributes;
    if (!required) throw new Error('A drum has no attribute.');
    const type = { ...drum, attributes: [{ ...required, code: 'label' }] };

    const problems = packageProblemsOf(
      [{ line, typed: '', packages: [drumWith({})] }],
      { weightUnit: null, packageTypes: [type] },
      translate,
    );

    expect(Object.keys(problems)).toEqual([
      attributeFieldKey(line.purchaseOrderLineId, 0, 'label'),
    ]);
  });
});

describe('another package type', () => {
  it('#40 TC3 keeps the values it also takes, and drops and names the others', () => {
    const draft = drumWith({ fill_height: '41.5', best_before: '2027-03-31', remark: ' ' });

    expect(withType(draft, drum, carton)).toMatchObject({
      typeKey: 'carton',
      attributes: { best_before: '2027-03-31' },
      droppedAttributes: ['Fill height'],
    });
  });

  it('#40 TC3 drops a choice the new type does not offer', () => {
    const smallDrum = {
      ...drum,
      typeKey: 'small_drum',
      attributes: drum.attributes.map((attribute) =>
        attribute.code === 'grade'
          ? { ...attribute, allowedValues: [{ value: 'a', label: 'Grade A' }] }
          : attribute,
      ),
    };

    expect(withType(drumWith({ grade: 'b' }), drum, smallDrum).droppedAttributes).toEqual([
      'Grade',
    ]);
    expect(withType(drumWith({ grade: 'a' }), drum, smallDrum).attributes).toEqual({ grade: 'a' });
  });

  it('#40 TC3 forgets what an earlier change removed', () => {
    const changed = { ...drumWith({}), droppedAttributes: ['Remark'] };

    expect(withType(changed, drum, carton).droppedAttributes).toEqual([]);
  });
});
