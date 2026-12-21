import { z } from 'zod';

/** Millimetres are base-10 decimal strings such as "25.4"; dots come only from `renderZpl`. */
export const millimetresSchema = z
  .string()
  .regex(/^(?:0|[1-9]\d*)(?:\.\d+)?$/, 'Use millimetres as a decimal string such as "25.4".');

const fieldNameSchema = z.string().min(1);

const placementShape = { xMm: millimetresSchema, yMm: millimetresSchema };

const textElementSchema = z.object({
  type: z.literal('text'),
  field: fieldNameSchema,
  ...placementShape,
  sizeMm: millimetresSchema,
});

const code128ElementSchema = z.object({
  type: z.literal('code128'),
  field: fieldNameSchema,
  ...placementShape,
  widthMm: millimetresSchema,
  heightMm: millimetresSchema,
  onlyIfFits: z.boolean().default(false),
});

const qrElementSchema = z.object({
  type: z.literal('qr'),
  field: fieldNameSchema,
  ...placementShape,
  sizeMm: millimetresSchema,
});

const lineElementSchema = z.object({
  type: z.literal('line'),
  ...placementShape,
  widthMm: millimetresSchema,
  heightMm: millimetresSchema,
});

export const labelElementSchema = z.discriminatedUnion('type', [
  textElementSchema,
  code128ElementSchema,
  qrElementSchema,
  lineElementSchema,
]);

export const labelTemplateSchema = z.object({
  widthMm: millimetresSchema,
  heightMm: millimetresSchema,
  elements: z.array(labelElementSchema),
});

export type LabelElement = z.infer<typeof labelElementSchema>;
export type LabelTemplate = z.infer<typeof labelTemplateSchema>;
export type FieldValues = Readonly<Record<string, string>>;
