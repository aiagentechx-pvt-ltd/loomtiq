import type { ItemDefinitionTopics } from '../../index';
import type { ItemImporter } from '../../application/item-import-preview';
import { definition, itemClass } from './attribute-fixtures';
import { UNIT_OK } from './helpers';

export const importDefinitions: ItemDefinitionTopics = {
  attributes: [
    definition({ code: 'attr_item' }),
    definition({ code: 'attr_weight', valueType: 'decimal', unitCode: 'KGM' }),
    definition({ code: 'attr_flag', valueType: 'boolean' }),
  ],
  classes: [itemClass('class_a', 'attr_item')],
};
const HEADERS = 'code,name,base_unit,base_decimals,class,attribute.attr_item';

const TYPED_HEADERS = `${HEADERS},attribute.attr_weight,attribute.attr_flag`;

/** Stands in for the host's unit lookup, and notes the codes of each call. */
export function unitsByCodesOf(calls: string[][] = []): ItemImporter['unitsByCodes'] {
  return (_tx, codes) => {
    calls.push([...codes]);
    const known = codes.filter((code) => code === 'KG');
    return Promise.resolve(new Map(known.map((code) => [code, { id: UNIT_OK, decimals: 3 }])));
  };
}

/** What the upload of these files says about them. */
export const csvUpload = { fileFormat: 'csv', decimalSeparator: '.', dateFormat: 'YYYY-MM-DD' };

export function csvBytes(...lines: string[]): Uint8Array {
  return new TextEncoder().encode([HEADERS, ...lines].join('\n'));
}

/** As `csvBytes`, with a decimal and a yes or no column at the end. */
export function typedCsvBytes(...lines: string[]): Uint8Array {
  return new TextEncoder().encode([TYPED_HEADERS, ...lines].join('\n'));
}
