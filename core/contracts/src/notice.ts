import { z } from 'zod';
import { applicationIdSchema } from './policy';

/** The longest sign-in notice, in characters. IAM holds the same limit. */
export const noticeTextLimit = 500;

const instant = (message: string) => z.iso.datetime(message);

/**
 * The fields of a sign-in notice. `validFrom` is inclusive and `validTo` is exclusive, both
 * UTC instants; a `null` `validTo` has no end. `application` is null for every application.
 */
const noticeFields = z.object({
  text: z.string('Enter the notice text.').superRefine((value, context) => {
    if (value.trim().length === 0) {
      context.addIssue({ code: 'custom', message: 'Enter the notice text.' });
    } else if (value.length > noticeTextLimit) {
      context.addIssue({
        code: 'custom',
        message: `Use at most ${noticeTextLimit} characters.`,
      });
    }
  }),
  validFrom: instant('Enter the start date and time.'),
  validTo: instant('Enter the end date and time.').nullable(),
  application: applicationIdSchema.nullable(),
});

function endsAfterStart(
  value: { validFrom: string; validTo: string | null },
  context: z.RefinementCtx,
) {
  if (value.validTo !== null && Date.parse(value.validTo) <= Date.parse(value.validFrom)) {
    context.addIssue({
      code: 'custom',
      path: ['validTo'],
      message: 'The end must be after the start.',
    });
  }
}

/** `POST /access/notices`. */
export const createNoticeSchema = noticeFields.superRefine(endsAfterStart);

export type CreateNoticeInput = z.infer<typeof createNoticeSchema>;

/** `PATCH /access/notices/:id`: the same fields, plus the version as read. */
export const updateNoticeSchema = noticeFields
  .extend({ version: z.number().int().min(1) })
  .superRefine(endsAfterStart);

export type UpdateNoticeInput = z.infer<typeof updateNoticeSchema>;

export const noticeStateSchema = z.enum(['current', 'scheduled', 'past', 'all']);

export type NoticeState = z.infer<typeof noticeStateSchema>;

/** `GET /access/notices?state=`. Leave `state` out for the notices that are current. */
export const noticeQuerySchema = z.object({
  state: noticeStateSchema.default('current'),
});

export type NoticeQuery = z.infer<typeof noticeQuerySchema>;

export const noticeDataSchema = z.object({
  id: z.uuid(),
  text: z.string(),
  validFrom: z.iso.datetime(),
  validTo: z.iso.datetime().nullable(),
  application: applicationIdSchema.nullable(),
  version: z.number().int().min(1),
});

export type NoticeData = z.infer<typeof noticeDataSchema>;

export const noticeListSchema = z.array(noticeDataSchema);
