export interface ConflictFieldView {
  id: string;
  label: string;
  latest: string;
  userValue?: string;
  userEdited: boolean;
  serverChanged: boolean;
  previous?: string;
}

function display(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  return String(value);
}

/**
 * The conflict response does not list changed fields or the user's patch.
 * Diff `server` against the record the form loaded, and keep the draft.
 */
export function diffConflict(input: {
  loaded: Record<string, unknown>;
  draft: Record<string, unknown>;
  server: Record<string, unknown>;
  fields: readonly { name: string; label: string }[];
}): ConflictFieldView[] {
  return input.fields.map((field) => {
    const loaded = display(input.loaded[field.name]);
    const draft = display(input.draft[field.name]);
    const latest = display(input.server[field.name]);
    const userEdited = draft !== loaded;
    const serverChanged = latest !== loaded;
    return {
      id: field.name,
      label: field.label,
      latest,
      userValue: userEdited ? draft : undefined,
      userEdited,
      serverChanged,
      previous: serverChanged && !userEdited ? loaded : undefined,
    };
  });
}
