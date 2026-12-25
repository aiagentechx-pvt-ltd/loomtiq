import { stockHealthDaysSchema, stockHealthLimits } from '@loomtiq/contracts';
import { z } from 'zod';
import { messageKeySchema } from './message-key';

/** A band without `lastDay` is open: it takes everything from `firstDay` on. */
const ageBandSchema = z.strictObject({
  messageKey: messageKeySchema,
  firstDay: z.number().int().min(0),
  lastDay: stockHealthDaysSchema.exactOptional(),
});

type AgeBand = z.infer<typeof ageBandSchema>;

/** What is wrong with a band after the one before it. Null when it follows without a gap or an overlap. */
function bandProblem(band: AgeBand, previous: AgeBand | undefined): string | null {
  const { messageKey, firstDay, lastDay } = band;
  if (previous !== undefined && previous.lastDay === undefined) {
    return `Band "${messageKey}" follows an open band. Only the last band has no last day.`;
  }
  // An open band before this one is refused above, so without a last day there is no band before it.
  const expectedDay = previous?.lastDay === undefined ? 0 : previous.lastDay + 1;
  if (firstDay !== expectedDay) {
    return `Band "${messageKey}" starts on day ${firstDay}. It must start on day ${expectedDay}, so that there is no gap or overlap.`;
  }
  if (lastDay !== undefined && lastDay < firstDay) {
    return `Band "${messageKey}" ends on day ${lastDay}, before it starts on day ${firstDay}.`;
  }
  return null;
}

const ageBandsSchema = z
  .array(ageBandSchema)
  .min(1, 'List at least one age band.')
  .superRefine((bands, ctx) => {
    bands.forEach((band, index) => {
      const message = bandProblem(band, bands[index - 1]);
      if (message !== null) {
        ctx.addIssue({ code: 'custom', path: [index], message });
      }
    });
    const last = bands.at(-1);
    if (last?.lastDay !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: [bands.length - 1, 'lastDay'],
        message: `Band "${last.messageKey}" is the last one, so it has no last day.`,
      });
    }
  });

/** The days are checked here and not by the element's schema, so that a refusal names them. */
const idleDayChoicesSchema = z
  .array(z.number())
  .min(1, 'List at least one number of idle days.')
  .superRefine((choices, ctx) => {
    choices.forEach((days, index) => {
      if (!stockHealthDaysSchema.safeParse(days).success) {
        ctx.addIssue({
          code: 'custom',
          path: [index],
          message: `${days} idle days is not a whole number from 1 to ${stockHealthLimits.daysMax}.`,
        });
      }
      if (choices.indexOf(days) < index) {
        ctx.addIssue({
          code: 'custom',
          path: [index],
          message: `${days} idle days is listed more than once.`,
        });
      }
    });
  });

/**
 * The pack topic `stock-health`: how stock is grouped by age, after which day it counts as old, and
 * after how many days without a movement it counts as idle. The first choice of idle days is the one
 * a screen starts with. Strict: a misspelt optional field would read as "no stock is old".
 */
export const stockHealthPackSchema = z
  .strictObject({
    ageBands: ageBandsSchema,
    oldAfterDays: stockHealthDaysSchema.exactOptional(),
    idleDayChoices: idleDayChoicesSchema,
  })
  .superRefine(({ ageBands, oldAfterDays }, ctx) => {
    if (oldAfterDays !== undefined && !ageBands.some(({ lastDay }) => lastDay === oldAfterDays)) {
      ctx.addIssue({
        code: 'custom',
        path: ['oldAfterDays'],
        message: `Stock counts as old after day ${oldAfterDays}, and no age band ends on that day.`,
      });
    }
  });

export type StockHealthPack = z.infer<typeof stockHealthPackSchema>;
