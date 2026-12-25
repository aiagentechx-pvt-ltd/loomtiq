import {
  publishRecipeVersionCommandSchema,
  recipeListQuerySchema,
  recipeMessages,
  recipeSchema,
  retireRecipeVersionCommandSchema,
  saveRecipeVersionCommandSchema,
} from '../src';

const id = '0199b2a0-7c31-7abc-8def-000000000010';
const secondId = '0199b2a0-7c31-7abc-8def-000000000011';
const thirdId = '0199b2a0-7c31-7abc-8def-000000000012';
const versionFourId = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';

const tolerance = { underPercent: '1', overPercent: '2.5' };
const quantityLine = { itemId: id, tolerance, quantity: { value: '2.5', unit: 'KGM' } };
const mainOutput = { role: 'main', itemId: id, expected: { kind: 'share', percent: '100' } };

const saveFields = {
  commandId: id,
  recipe: { kind: 'new', outputItemId: id },
  outputs: [mainOutput],
};
const byQuantity = {
  ...saveFields,
  basis: 'by_quantity',
  baseBatch: { value: '1000', unit: 'KGM' },
  lines: [quantityLine],
};

const percentageLine = (percentage: unknown) => ({ itemId: id, tolerance, percentage });
const byPercentage = (...percentages: unknown[]) => ({
  ...saveFields,
  basis: 'by_percentage',
  batchUnit: 'KGM',
  lines: percentages.map(percentageLine),
});

/** The refusals of a save as "path: message"; empty when it is accepted. */
function refusals(command: unknown): string[] {
  const result = saveRecipeVersionCommandSchema.safeParse(command);
  return (result.error?.issues ?? []).map((issue) => `${issue.path.join('.')}: ${issue.message}`);
}

describe('save a recipe version', () => {
  it('#1486 TC1 accepts percentages that add up to exactly 100', () => {
    expect(refusals(byPercentage('40', '35', '25'))).toEqual([]);
    expect(refusals(byPercentage('33.3', '33.3', '33.4'))).toEqual([]);
    expect(refusals(byPercentage('99.999999', '0.000001'))).toEqual([]);
  });

  it.each([[['33.3', '33.3', '33.3']], [['50', '50.000001']]])(
    '#1486 TC1 refuses percentages %j, which do not add up to 100',
    (percentages) => {
      expect(refusals(byPercentage(...percentages))).toEqual([
        `lines: ${recipeMessages.percentagesNotHundred}`,
      ]);
    },
  );

  it('#1486 TC1 refuses a percentage that is not a decimal at its own field', () => {
    expect(refusals(byPercentage('abc', '100'))[0]).toMatch(/^lines\.0\.percentage: /);
  });

  it('#1486 TC1 refuses a percentage of zero', () => {
    expect(refusals(byPercentage('100', '0.0'))).toEqual([
      `lines.1.percentage: ${recipeMessages.percentagePositive}`,
    ]);
  });

  it('#1486 TC2 refuses a line that carries the figure of the other basis', () => {
    const quantity = { value: '5', unit: 'KGM' };
    expect(
      refusals({ ...byPercentage('100'), lines: [{ ...percentageLine('100'), quantity }] })[0],
    ).toMatch(/^lines\.0: .*quantity/);
    expect(refusals({ ...byQuantity, lines: [{ ...quantityLine, percentage: '100' }] })[0]).toMatch(
      /^lines\.0: .*percentage/,
    );
  });

  it('#1486 TC2 refuses a version that carries the batch of the other basis', () => {
    const { baseBatch } = byQuantity;
    expect(refusals({ ...byPercentage('100'), baseBatch })).toEqual([
      expect.stringMatching(/^: .*baseBatch/),
    ]);
    expect(refusals({ ...byQuantity, batchUnit: 'KGM' })).toEqual([
      expect.stringMatching(/^: .*batchUnit/),
    ]);
  });

  it.each([
    ['no main output', [{ ...mainOutput, role: 'co_product' }]],
    ['two main outputs', [mainOutput, { ...mainOutput, itemId: secondId }]],
  ])('#1486 TC3 refuses a version with %s', (_name, outputs) => {
    expect(refusals({ ...byQuantity, outputs })).toEqual([
      `outputs: ${recipeMessages.oneMainOutput}`,
    ]);
  });

  it('#1486 TC3 accepts co-products and by-products beside the main output', () => {
    const quantity = { value: '20', unit: 'KGM' };
    const outputs = [
      mainOutput,
      { role: 'co_product', itemId: secondId, expected: { kind: 'quantity', quantity } },
      { role: 'by_product', itemId: thirdId, expected: { kind: 'share', percent: '3' } },
    ];
    expect(refusals({ ...byQuantity, outputs })).toEqual([]);
  });

  it('#1486 TC3 refuses an item and variant that is an output twice', () => {
    const coProduct = { ...mainOutput, role: 'co_product' };
    for (const itemId of [id, id.toUpperCase()]) {
      expect(refusals({ ...byQuantity, outputs: [mainOutput, { ...coProduct, itemId }] })).toEqual([
        `outputs: ${recipeMessages.outputRepeated}`,
      ]);
    }
    const outputs = [mainOutput, { ...coProduct, variantId: secondId }];
    expect(refusals({ ...byQuantity, outputs })).toEqual([]);
  });

  it('#1486 TC2 refuses an output by quantity on a version by percentage, which has no base batch', () => {
    const expected = { kind: 'quantity', quantity: { value: '20', unit: 'KGM' } };
    const outputs = [{ ...mainOutput, expected }];
    expect(refusals({ ...byPercentage('100'), outputs })[0]).toMatch(/^outputs\.0\.expected/);
  });

  it('#1486 TC4 refuses a balance line on a version by quantity', () => {
    expect(refusals({ ...byQuantity, lines: [{ ...quantityLine, balance: true }] })[0]).toMatch(
      /^lines\.0: .*balance/,
    );
  });

  it('#1486 TC4 allows one balance line by percentage, and refuses a second', () => {
    const balanceLine = { ...percentageLine('50'), balance: true };
    const withLines = (...lines: unknown[]) => ({ ...byPercentage(), lines });
    expect(refusals(withLines(balanceLine, percentageLine('50')))).toEqual([]);
    expect(refusals(withLines(balanceLine, balanceLine))).toEqual([
      `lines: ${recipeMessages.balanceLineRepeated}`,
    ]);
  });

  it.each([
    ['percentage', byPercentage(100), 'lines.0.percentage'],
    ['base batch', { ...byQuantity, baseBatch: { value: 1000, unit: 'KGM' } }, 'baseBatch.value'],
    [
      'tolerance',
      {
        ...byQuantity,
        lines: [{ ...quantityLine, tolerance: { ...tolerance, overPercent: 2.5 } }],
      },
      'lines.0.tolerance.overPercent',
    ],
    [
      'quantity',
      { ...byQuantity, lines: [{ ...quantityLine, quantity: { value: 2.5, unit: 'KGM' } }] },
      'lines.0.quantity.value',
    ],
  ])('#1486 TC5 refuses a %s given as a JavaScript number', (_name, command, path) => {
    expect(refusals(command)).toHaveLength(1);
    expect(refusals(command)[0]).toMatch(new RegExp(`^${path}: `));
  });

  it('#1486 TC6 accepts the same item at two stages', () => {
    const lines = [
      { ...quantityLine, stage: 'First mix' },
      { ...quantityLine, stage: 'Second mix' },
    ];
    expect(refusals({ ...byQuantity, lines })).toEqual([]);
  });

  it('#1486 TC7 needs both the lot attribute and the rule of a link, or neither', () => {
    const withLink = (link: object) => ({ ...byQuantity, lines: [{ ...quantityLine, ...link }] });
    const refusedAt = (field: string) => [`lines.0.${field}: ${recipeMessages.linkIncomplete}`];
    expect(refusals(withLink({ linkAttributeKey: 'density', linkRule: 'multiply' }))).toEqual([]);
    expect(refusals(withLink({ linkRule: 'divide' }))).toEqual(refusedAt('linkAttributeKey'));
    expect(refusals(withLink({ linkAttributeKey: 'density' }))).toEqual(refusedAt('linkRule'));
  });

  it('#1486 TC8 refuses a version by percentage without its batch unit', () => {
    const { batchUnit: _omitted, ...withoutUnit } = byPercentage('100');
    expect(refusals(withoutUnit)).toHaveLength(1);
    expect(refusals(withoutUnit)[0]).toMatch(/^batchUnit: /);
  });

  it('#1486 starts a new version of a recipe unless a draft is named', () => {
    const recipe = { kind: 'existing', recipeId: id };
    const draft = { recipeVersionId: secondId, expectedVersion: 3 };
    const savedRecipe = (input: object) =>
      saveRecipeVersionCommandSchema.parse({ ...byQuantity, recipe: input }).recipe;
    expect(savedRecipe(recipe)).toEqual({ ...recipe, draft: null });
    expect(savedRecipe({ ...recipe, draft })).toEqual({ ...recipe, draft });
  });

  it('#1486 refuses a draft of a recipe that does not exist yet', () => {
    const draft = { recipeVersionId: secondId, expectedVersion: 3 };
    const recipe = { ...saveFields.recipe, draft };
    expect(refusals({ ...byQuantity, recipe })[0]).toMatch(/^recipe: .*draft/);
  });

  it.each([
    ['100', true],
    ['100.0', true],
    ['100.1', false],
    ['150', false],
  ])('#1486 a tolerance of %s percent under the line is accepted: %s', (underPercent, accepted) => {
    const lines = [{ ...quantityLine, tolerance: { ...tolerance, underPercent } }];
    expect(refusals({ ...byQuantity, lines }).length === 0).toBe(accepted);
  });

  it('#1486 refuses a command id that is not a UUID version 7', () => {
    expect(refusals({ ...byQuantity, commandId: versionFourId })[0]).toMatch(/^commandId: /);
  });
});

describe('publish and retire a recipe version', () => {
  it.each([
    ['publish', publishRecipeVersionCommandSchema],
    ['retire', retireRecipeVersionCommandSchema],
  ])('#1486 %s needs the command id, the version id and the version read', (_name, schema) => {
    const command = { commandId: id, recipeVersionId: secondId, expectedVersion: 1 };
    expect(schema.safeParse(command).success).toBe(true);
    for (const field of ['commandId', 'recipeVersionId', 'expectedVersion'] as const) {
      expect(schema.safeParse({ ...command, [field]: undefined }).success).toBe(false);
    }
  });
});

describe('recipe reads', () => {
  it('#1486 filters the list by output item and status, 50 to a page', () => {
    expect(recipeListQuerySchema.parse({ outputItemId: id, status: 'published' })).toEqual({
      outputItemId: id,
      status: 'published',
      pageSize: 50,
    });
  });

  it('#1486 refuses a list status that no recipe version has', () => {
    expect(recipeListQuerySchema.safeParse({ status: 'open' }).success).toBe(false);
  });

  it('#1486 shows a recipe with a version of each basis', () => {
    const item = { id, code: 'ITEM-A', name: 'Item A' };
    const versionFields = {
      recipeVersionId: id,
      version: 1,
      createdBy: { id, name: 'Asha' },
      createdAt: '2026-12-25T08:00:00.000Z',
      outputs: [{ role: 'main', item, variant: null, expected: { kind: 'share', percent: '100' } }],
    };
    const lineFields = {
      lineNo: 1,
      item,
      variant: null,
      stage: null,
      tolerance,
      linkAttributeKey: null,
      linkRule: null,
    };
    const recipe = {
      recipeId: id,
      outputItem: item,
      outputVariant: null,
      versions: [
        {
          ...versionFields,
          versionNumber: 2,
          status: 'draft',
          basis: 'by_percentage',
          batchUnit: 'KGM',
          lines: [{ ...lineFields, percentage: '100', balance: true }],
        },
        {
          ...versionFields,
          versionNumber: 1,
          status: 'published',
          basis: 'by_quantity',
          baseBatch: { value: '1000', unit: 'KGM' },
          lines: [{ ...lineFields, quantity: { value: '2.5', unit: 'KGM' } }],
        },
      ],
    };
    expect(recipeSchema.parse(recipe)).toEqual(recipe);
  });
});
