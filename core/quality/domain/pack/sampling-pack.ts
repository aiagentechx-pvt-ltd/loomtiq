import { z } from 'zod';
import { acceptanceCountParamsSchema } from '../scoring/acceptance-count-params';
import { packCodeSchema, packMessageKeySchema } from './defects-pack';
import { addRepeatedCodeIssues } from './repeated-codes';

const countFromOne = z.number().int().min(1);

const bandSchema = z.object({
  lotSizeFrom: countFromOne,
  /** Null: no upper end. */
  lotSizeTo: countFromOne.nullable(),
  sampleSize: countFromOne,
  /** The accept and reject numbers of each severity class. */
  classes: acceptanceCountParamsSchema.shape.classes,
});

const tableSchema = z.object({
  code: packCodeSchema,
  labelKey: packMessageKeySchema,
  bands: z.array(bandSchema).min(1, 'A sampling table must have at least one band.'),
});

type PackTable = z.infer<typeof tableSchema>;
type PackBand = PackTable['bands'][number];

/** The severity classes of a table; every band gives numbers for the same ones. */
export function tableClassCodes({ bands }: PackTable): string[] {
  return Object.keys(bands[0]?.classes ?? {});
}

function rangeOf({ lotSizeFrom, lotSizeTo }: PackBand): string {
  return lotSizeTo === null ? `from ${lotSizeFrom}` : `${lotSizeFrom} to ${lotSizeTo}`;
}

/** Every lot size up to the last band's end falls into exactly one band. */
function bandRangeProblem(band: PackBand, previous: PackBand | undefined): string | undefined {
  if (band.lotSizeTo !== null && band.lotSizeTo < band.lotSizeFrom) {
    return 'ends before it starts';
  }
  if (previous === undefined) {
    return band.lotSizeFrom === 1 ? undefined : 'does not start at 1, though it is the first';
  }
  if (previous.lotSizeTo === null) {
    return 'follows a band with no upper end';
  }
  const expectedStart = previous.lotSizeTo + 1;
  return band.lotSizeFrom === expectedStart
    ? undefined
    : `does not start at ${expectedStart}, right after the band before it`;
}

/** The class codes that only one of the band and the table's first band has. */
function differingClassCodes(band: PackBand, classCodes: readonly string[]): string[] {
  const bandCodes = Object.keys(band.classes);
  return [
    ...classCodes.filter((code) => !bandCodes.includes(code)),
    ...bandCodes.filter((code) => !classCodes.includes(code)),
  ];
}

function addBandIssues(table: PackTable, tableIndex: number, ctx: z.RefinementCtx): void {
  const classCodes = tableClassCodes(table);
  table.bands.forEach((band, bandIndex) => {
    const path = ['tables', tableIndex, 'bands', bandIndex];
    const named = `Band ${rangeOf(band)} of table "${table.code}"`;
    const rangeProblem = bandRangeProblem(band, table.bands[bandIndex - 1]);
    if (rangeProblem !== undefined) {
      ctx.addIssue({ code: 'custom', path, message: `${named} ${rangeProblem}.` });
    }
    differingClassCodes(band, classCodes).forEach((classCode) => {
      ctx.addIssue({
        code: 'custom',
        path: [...path, 'classes'],
        message: `${named} and its first band do not both list severity class "${classCode}".`,
      });
    });
  });
}

/** The pack topic `sampling-tables`: an industry's published tables, by lot size. */
export const samplingTablesPackSchema = z
  .object({ tables: z.array(tableSchema) })
  .superRefine((pack, ctx) => {
    addRepeatedCodeIssues(
      pack.tables.map((table) => table.code),
      ['tables'],
      ctx,
    );
    pack.tables.forEach((table, index) => {
      addBandIssues(table, index, ctx);
    });
  });

export type SamplingTablesPack = z.infer<typeof samplingTablesPackSchema>;
