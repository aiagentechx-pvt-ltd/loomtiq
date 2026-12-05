import { z } from 'zod';

export const id = z.uuid();
export const date = z.iso.date();
export const count = z.number().int().min(0);
export const person = z.object({ id, name: z.string() });
export const namedRef = z.object({ id, code: z.string(), name: z.string() });
export const variantRef = z.object({ id, code: z.string(), label: z.string() });
