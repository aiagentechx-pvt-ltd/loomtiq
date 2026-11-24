import type { FieldValues, Resolver } from 'react-hook-form';
import type { ZodType } from 'zod';

/** react-hook-form resolver over a zod schema. Zod 4, without @hookform/resolvers. */
export function zodResolver<T extends FieldValues>(schema: ZodType<T>): Resolver<T> {
  return (async (values) => {
    const parsed = schema.safeParse(values);
    if (parsed.success) {
      return { values: parsed.data, errors: {} };
    }
    const errors: Record<string, { type: string; message: string }> = {};
    for (const issue of parsed.error.issues) {
      const name = issue.path.length === 0 ? 'root' : issue.path.map(String).join('.');
      if (!errors[name]) {
        errors[name] = { type: String(issue.code), message: issue.message };
      }
    }
    return { values: {}, errors };
  }) as Resolver<T>;
}
