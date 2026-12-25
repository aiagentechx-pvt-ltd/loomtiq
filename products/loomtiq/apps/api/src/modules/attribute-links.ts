import type { AttributeDefinition } from '@loomtiq/inventory';
import { convertsTo, type StandardsPack } from '@loomtiq/quality';

type PackStandard = StandardsPack['standards'][number];

interface AttributeLinkProblem {
  readonly path: (string | number)[];
  readonly message: string;
}

/** Why a measurement in this unit can never be written to the attribute, or null when it can. */
function linkRefusal(definition: AttributeDefinition | undefined, unit: string): string | null {
  if (definition === undefined) {
    return 'which the pack does not define';
  }
  if (!definition.sources.includes('measured')) {
    return 'which does not allow the source "measured"';
  }
  if (definition.unitCode === undefined) {
    return `which is not a decimal but of type ${definition.valueType}`;
  }
  if (!convertsTo(unit, definition.unitCode)) {
    return `whose unit ${definition.unitCode} does not convert from ${unit}`;
  }
  return null;
}

/** The links of one standard that could never be written; a decision must not be the first to find out. */
export function attributeLinkProblems(
  standard: Pick<PackStandard, 'code' | 'characteristics'>,
  standardIndex: number,
  definitions: readonly AttributeDefinition[],
): AttributeLinkProblem[] {
  return standard.characteristics.flatMap(({ code, unit, attributeCode }, index) => {
    if (attributeCode === undefined) {
      return [];
    }
    const refusal = linkRefusal(
      definitions.find((definition) => definition.code === attributeCode),
      unit,
    );
    if (refusal === null) {
      return [];
    }
    return [
      {
        path: ['standards', standardIndex, 'characteristics', index, 'attributeCode'],
        message: `Standard "${standard.code}" links characteristic "${code}" to attribute "${attributeCode}", ${refusal}.`,
      },
    ];
  });
}
