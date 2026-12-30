import { inventoryReadLimits } from '@loomtiq/contracts';
import { addDecimal, compareDecimal } from '@loomtiq/decimal';
import { z } from 'zod';
import { packMessageKeySchema } from './defects-pack';

const WHOLE_SCORE = '100';

const { integerDigits, decimalDigits } = inventoryReadLimits;
const decimalMessage = `Write a decimal of zero or more as a string such as "20" or "2.5", with up to ${integerDigits} digits before the decimal point and ${decimalDigits} decimals.`;
const decimalPattern = new RegExp(
  `^(0|[1-9][0-9]{0,${integerDigits - 1}})(\\.[0-9]{1,${decimalDigits}})?$`,
);

/** `abort` stops the later checks, which would throw on text that is not a decimal. */
const scorecardDecimalSchema = z
  .string(decimalMessage)
  .regex(decimalPattern, { message: decimalMessage, abort: true });

const aboveZeroSchema = scorecardDecimalSchema.refine((figure) => compareDecimal(figure, '0') > 0, {
  message: 'Write a figure above zero.',
});

const rateSchema = z.strictObject({
  /** `first_pass`: lots passed at their first decision. `accepted_lots`: lots not rejected. */
  figure: z.enum(['first_pass', 'accepted_lots']),
  weight: aboveZeroSchema,
});

const headlineSchema = z
  .strictObject({
    figure: z.literal('headline'),
    weight: aboveZeroSchema,
    /** The average of the headline measure that earns the whole weight. */
    best: scorecardDecimalSchema,
    /** The average that earns nothing, as does everything beyond it. */
    worst: scorecardDecimalSchema,
  })
  .refine(({ best, worst }) => compareDecimal(best, worst) !== 0, {
    path: ['worst'],
    message: 'The best and the worst figure must differ.',
  });

const partSchema = z.discriminatedUnion('figure', [rateSchema, headlineSchema]);

const bandSchema = z.strictObject({
  /** The lowest score of the band, out of 100. */
  from: scorecardDecimalSchema.refine((from) => compareDecimal(from, WHOLE_SCORE) <= 0, {
    message: 'A band starts at 100 or lower.',
  }),
  labelKey: packMessageKeySchema,
});

function addPartIssues(parts: readonly z.infer<typeof partSchema>[], ctx: z.RefinementCtx): void {
  parts.forEach(({ figure }, index) => {
    if (parts.findIndex((part) => part.figure === figure) !== index) {
      ctx.addIssue({
        code: 'custom',
        path: ['parts', index, 'figure'],
        message: `Figure "${figure}" is listed more than once.`,
      });
    }
  });
  const sum = parts.reduce((total, { weight }) => addDecimal(total, weight), '0');
  if (compareDecimal(sum, WHOLE_SCORE) !== 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['parts'],
      message: `The weights add up to ${sum}, not ${WHOLE_SCORE}.`,
    });
  }
}

/** Without these two rules a score could belong to no band, or to a different one than it seems. */
function addBandIssues(bands: readonly z.infer<typeof bandSchema>[], ctx: z.RefinementCtx): void {
  bands.forEach(({ from }, index) => {
    const better = bands[index - 1];
    if (better && compareDecimal(from, better.from) >= 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['bands', index, 'from'],
        message: `List the best band first: ${from} is not below ${better.from}.`,
      });
    }
  });
  const lowest = bands.at(-1);
  if (lowest && compareDecimal(lowest.from, '0') !== 0) {
    ctx.addIssue({
      code: 'custom',
      path: ['bands', bands.length - 1, 'from'],
      message: `The lowest band starts at 0, not at ${lowest.from}.`,
    });
  }
}

/** The pack topic `scorecard`: how the figures of a supplier become a score out of 100 and a grade. */
export const scorecardPackSchema = z
  .strictObject({
    parts: z.array(partSchema).min(1, 'List at least one part of the score.'),
    bands: z.array(bandSchema).min(1, 'List at least one band.'),
    /** By how many points a score must change to count as improving or worsening. */
    trendMargin: aboveZeroSchema,
  })
  .superRefine(({ parts, bands }, ctx) => {
    addPartIssues(parts, ctx);
    addBandIssues(bands, ctx);
  });

export type ScorecardPack = z.infer<typeof scorecardPackSchema>;
