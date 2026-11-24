const KIND = /^[a-z][a-z0-9-]{0,40}$/;
const BUSINESS_KEY = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,179}$/;
const STEP_NAME = /^[a-z0-9-]{1,40}$/;

/**
 * Deterministic workflow id `kind:key`. A retried request or a double click
 * produces the same id, so the runtime starts the workflow once.
 * Example: `grn-approve:<grnId>`.
 */
export function workflowIdFor(kind: string, businessKey: string): string {
  if (!KIND.test(kind)) {
    throw new Error('Workflow kind must be a short lowercase slug (letters, digits, hyphens).');
  }
  if (!BUSINESS_KEY.test(businessKey)) {
    throw new Error(
      'Business key must be 1-180 characters and contain only letters, digits, and . _ : -',
    );
  }
  return `${kind}:${businessKey}`;
}

/**
 * Idempotency key for a step that leaves the database (PDF, email, bank file).
 * The step checks it before acting and passes it to the external system.
 */
export function externalStepKey(workflowId: string, stepName: string): string {
  if (workflowId.trim() === '') {
    throw new Error('Workflow id is required for an idempotency key.');
  }
  if (!STEP_NAME.test(stepName)) {
    throw new Error('Step name must be a lowercase slug.');
  }
  return `${workflowId}:${stepName}`;
}
