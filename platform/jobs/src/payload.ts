/**
 * Values copied into workflow inputs, outputs, events, and messages. The
 * `dbos` tables are readable by the runtime role across tenants, so a payload
 * is ids only: a tenant id, a user id, a workflow id, a business key, or a
 * status token. An amount, an email address, or free text is rejected.
 */
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,200}$/;
const AMOUNT = /\d+\.\d+/;

export class WorkflowPayloadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WorkflowPayloadError';
  }
}

/** A string that has passed {@link workflowIdValue}. */
export type WorkflowId = string & { readonly __workflowId: unique symbol };

export function workflowIdValue(value: string, field: string): WorkflowId {
  if (typeof value !== 'string' || !ID.test(value) || value.includes('@') || AMOUNT.test(value)) {
    throw new WorkflowPayloadError(
      `${field} must be an id. Amounts, email addresses, and free text are not stored on a workflow.`,
    );
  }
  return value as WorkflowId;
}

type Checked<T> = {
  [K in keyof T]: T[K] extends readonly string[] ? WorkflowId[] : WorkflowId;
};

/** Checks every string, and every string inside an array, in a flat payload. */
export function workflowPayload<T extends Record<string, string | readonly string[]>>(
  kind: 'input' | 'output' | 'event' | 'message',
  payload: T,
): Checked<T> {
  const checked: Record<string, WorkflowId | WorkflowId[]> = {};
  for (const [key, value] of Object.entries(payload)) {
    const field = `${kind}.${key}`;
    checked[key] =
      typeof value === 'string'
        ? workflowIdValue(value, field)
        : value.map((item) => workflowIdValue(item, field));
  }
  return checked as Checked<T>;
}
