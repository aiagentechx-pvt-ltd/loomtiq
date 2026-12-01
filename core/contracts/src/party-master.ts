import { z } from 'zod';

/** Supplier first. Customer and subcontractor come later. */

  codeRequired: 'Code is required.',
  codeShape: 'Code uses letters, digits, dots, underscores and hyphens.',
  nameRequired: 'Name is required.',
  codeTaken: 'Another party already has this code.',
  notFound: 'The party was not found.',
} as const;

const code = z
  .string()
const name = z
  .string()

  code,
  name,
});

  id: z.uuid(),
  code: z.string(),
  name: z.string(),
  active: z.boolean(),
  version: z.number().int().positive(),
  createdAt: z.iso.datetime(),
  createdBy: z.uuid(),
  updatedAt: z.iso.datetime(),
  updatedBy: z.uuid(),
});

