import { z } from 'zod';

export const messageKeySchema = z
  .string()
  .regex(
    /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/,
    'Message key is dotted words, for example "pack.name.group.key".',
  );
